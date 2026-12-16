#include "internal.h"
#include <numeric>

namespace {
// Invert topology only when it changes. Each shader gathers all contributions
// to one particle, without atomics on floating point positions.
template<class T> struct Adjacency {
    std::vector<int> starts;
    std::vector<std::pair<int,T>> links;
    explicit Adjacency(int n): starts(n+1) {}
    void add(int vertex,T data) {
        if(vertex<0 || vertex>=int(starts.size())-1) throw std::out_of_range("Invalid constraint vertex");
        ++starts[vertex+1];
        links.emplace_back(vertex,data);
    }
    void upload(Buffer& offsets,Buffer& items) {
        std::partial_sum(starts.begin(),starts.end(),starts.begin());
        offsets.upload(starts);
        std::vector<T> sorted(links.size());
        for(auto& p:links) sorted[starts[p.first]++]=p.second;
        items.upload(sorted);
    }
};
struct Edge { int j; float length,k; };
struct Cluster { int start,count; float k,threshold,creep,pad[3]; };
struct Member { V3 rest; int particle; };
struct Link { int cluster,member; float k,pad; };
struct Balloon { int start,count; float target,scale,multiplier,pad[3]; };
static_assert(sizeof(Balloon)==32 && sizeof(Cluster)==32 && sizeof(Member)==16);
void tagFaces(NvFlexSolver* s) {
    for(auto& f:s->triangles) f[3]=-1;
    for(int i=0;i<s->numInflatables;++i) {
        auto r=s->ranges[i];
        for(int j=r[0];j<r[0]+r[1] && j<s->numTris;++j) s->triangles.at(j)[3]=i;
    }
    s->faces.upload(s->triangles);
}
template<class T> void put(NvFlexBuffer* buf,int i,T v) {
    if(buf) buf->resolve();
    if(buf && i<buf->count && sizeof(T)<=size_t(buf->stride))
        memcpy(buf->data.data()+i*buf->stride,&v,sizeof(v));
}
}
void NvFlexSetSprings(NvFlexSolver* s,NvFlexBuffer* idx,NvFlexBuffer* lengths,NvFlexBuffer* stiffness,int n) {
    Adjacency<Edge> adj(s->desc.maxParticles);
    s->springs.resize(n);
    for(int i=0;i<n;++i) {
        int a=idx->get<int>(2*i),b=idx->get<int>(2*i+1);
        float d=lengths->get<float>(i),k=stiffness->get<float>(i);
        s->springs[i]={a,b,d,k};
        adj.add(a,{b,d,k}); adj.add(b,{a,d,k});
    }
    adj.upload(s->springStarts,s->edges);
}
void NvFlexGetSprings(NvFlexSolver* s,NvFlexBuffer* idx,NvFlexBuffer* lengths,NvFlexBuffer* stiffness,int n) {
    for(int i=0;i<std::min(n,int(s->springs.size()));++i) {
        auto& p=s->springs[i];
        put(idx,2*i,p.a); put(idx,2*i+1,p.b); put(lengths,i,p.length); put(stiffness,i,p.k);
    }
}
void NvFlexSetRigids(NvFlexSolver* s,NvFlexBuffer* offsets,NvFlexBuffer* idx,NvFlexBuffer* local,
                     NvFlexBuffer* normals,NvFlexBuffer* stiffness,NvFlexBuffer* thresholds,NvFlexBuffer* creeps,
                     NvFlexBuffer* rot,NvFlexBuffer* center,int n,int total) {
    Adjacency<Link> adj(s->desc.maxParticles);
    std::vector<Member> members(total);
    std::vector<Cluster> clusters(n);
    std::vector<V4> q(n);
    std::vector<V3> c(n);
    for(int i=0;i<n;++i) {
        int first=offsets->get<int>(i),last=offsets->get<int>(i+1);
        if(first<0 || last<first || last>total) { s->library->report("Invalid rigid offsets"); return; }
        float k=stiffness->get<float>(i);
        clusters[i]={first,last-first,k,item<float>(thresholds,i),item<float>(creeps,i)};
        c[i]=item<V3>(center,i);
        q[i]=item<V4>(rot,i,{0,0,0,1});
        for(int j=first;j<last;++j) {
            int particle=idx->get<int>(j);
            members[j]={local->get<V3>(j),particle};
            adj.add(particle,{i,j,k,0});
        }
    }
    adj.upload(s->clusterStarts,s->membership);
    s->clusters.upload(clusters); s->local.upload(members);
    s->rotation.upload(q); s->center.upload(c);
    s->rigidNormals.alloc(normals?size_t(total)*16:0);
    transfer(s->rigidNormals,normals,16,true);
    s->hasPlasticity=std::any_of(clusters.begin(),clusters.end(),
        [](const Cluster& c) { return c.creep>0.f; });
    s->numRigids=n;
}
void NvFlexGetRigids(NvFlexSolver* s,NvFlexBuffer* offsets,NvFlexBuffer* idx,NvFlexBuffer* rest,
                     NvFlexBuffer* normals,NvFlexBuffer* stiffness,NvFlexBuffer* thresholds,NvFlexBuffer* creeps,
                     NvFlexBuffer* rot,NvFlexBuffer* center) {
    transfer(s->rigidNormals,normals,16,false);
    transfer(s->rotation,rot,16,false);
    transfer(s->center,center,12,false);
    if(offsets || stiffness || thresholds || creeps) {
        std::vector<Cluster> clusters(s->numRigids);
        s->clusters.read(clusters.data(),s->clusters.bytes);
        for(int i=0;i<s->numRigids;++i) {
            auto& c=clusters[i];
            put(offsets,i,c.start); put(offsets,i+1,c.start+c.count);
            put(stiffness,i,c.k); put(thresholds,i,c.threshold); put(creeps,i,c.creep);
        }
    }
    if(idx || rest) {
        std::vector<Member> members(s->local.bytes/sizeof(Member));
        s->local.read(members.data(),s->local.bytes);
        for(int i=0;i<int(members.size());++i) { put(idx,i,members[i].particle); put(rest,i,members[i].rest); }
    }
}
void NvFlexSetDynamicTriangles(NvFlexSolver* s,NvFlexBuffer* indices,NvFlexBuffer* normals,int n) {
    Adjacency<int> adj(s->desc.maxParticles);
    s->triangles.resize(n);
    for(int i=0;i<n;++i) for(int k=0;k<3;++k) {
        int p=indices->get<int>(i*3+k);
        s->triangles[i][k]=p;
        adj.add(p,i);
    }
    adj.upload(s->triStarts,s->tri);
    s->numTris=n;
    tagFaces(s);
    s->triNormals.alloc(size_t(n)*12);
    transfer(s->triNormals,normals,12,true);
}
void NvFlexGetDynamicTriangles(NvFlexSolver* s,NvFlexBuffer* indices,NvFlexBuffer* normals,int n) {
    if(indices) for(int i=0;i<std::min(n,s->numTris);++i)
        for(int k=0;k<3;++k) put(indices,i*3+k,s->triangles[i][k]);
    NvFlexCopyDesc d{0,0,n};
    transfer(s->triNormals,normals,12,false,&d);
}
void NvFlexSetInflatables(NvFlexSolver* s,NvFlexBuffer* offsets,NvFlexBuffer* counts,NvFlexBuffer* volumes,
                         NvFlexBuffer* pressures,NvFlexBuffer* scales,int n) {
    s->ranges.resize(n);
    std::vector<Balloon> configs(n);
    for(int i=0;i<n;++i) {
        int first=offsets->get<int>(i),count=counts->get<int>(i);
        s->ranges[i]={first,count};
        configs[i]={first,count,volumes->get<float>(i)*pressures->get<float>(i),scales->get<float>(i)};
    }
    s->numInflatables=n;
    s->balloons.upload(configs);
    tagFaces(s);
}
