#include "internal.h"
#include <numeric>

namespace {
struct Triangle { V4 a,b,c; };

// Pre-order AABB tree with relative escape offsets. No traversal stack is
// needed on the GPU and multiple instances share one mesh in local space.
void buildTree(std::vector<V4>& data,Triangle* t,int count) {
    if(count==0) return;
    int root=int(data.size());
    V4 lo=t->a,hi=t->a;
    for(int i=0;i<count;++i) for(auto v:{t[i].a,t[i].b,t[i].c}) {
        for(int k=0;k<3;++k) {
            lo[k]=std::min(lo[k],v[k]);
            hi[k]=std::max(hi[k],v[k]);
        }
    }
    lo[3]=0;
    hi[3]=0;
    data.push_back(lo);
    data.push_back(hi);
    if(count<=4) {
        data[root+1][3]=float(count);
        for(int i=0;i<count;++i) data.insert(data.end(),{t[i].a,t[i].b,t[i].c});
    } else {
        int axis=0;
        for(int k=1;k<3;++k) if(hi[k]-lo[k]>hi[axis]-lo[axis]) axis=k;
        int half=count/2;
        auto centroid=[axis](const Triangle& v){return v.a[axis]+v.b[axis]+v.c[axis];};
        std::nth_element(t,t+half,t+count,[&](const Triangle& a,const Triangle& b){return centroid(a)<centroid(b);});
        buildTree(data,t,half);
        buildTree(data,t+half,count-half);
    }
    data[root][3]=float(data.size()-root);
}
void bounds(Asset& a,const float* lower,const float* upper) {
    memcpy(a.lower.data(),lower,12);
    memcpy(a.upper.data(),upper,12);
    a.data.clear();
}
int list(const std::map<unsigned,Asset>& assets,unsigned* out,int n) {
    int i=0;
    for(auto& e:assets) if(out && i<n) out[i++]=e.first;
    return int(assets.size());
}
}
#define ASSET(Name,slot) \
unsigned NvFlexCreate##Name(NvFlexLibrary* l) { unsigned id=l->nextId++; l->assets[slot][id]; return id; } \
void NvFlexDestroy##Name(NvFlexLibrary* l,unsigned id) { l->assets[slot].erase(id); ++l->revision; }
ASSET(ConvexMesh,0)
ASSET(TriangleMesh,1)
ASSET(DistanceField,2)
#undef ASSET
int NvFlexGetConvexMeshes(NvFlexLibrary* l,unsigned* a,int n) { return list(l->assets[0],a,n); }
int NvFlexGetTriangleMeshes(NvFlexLibrary* l,unsigned* a,int n) { return list(l->assets[1],a,n); }
int NvFlexGetDistanceFields(NvFlexLibrary* l,unsigned* a,int n) { return list(l->assets[2],a,n); }
void NvFlexGetConvexMeshBounds(NvFlexLibrary* l,unsigned id,float* lo,float* hi) {
    auto& a=l->assets[0].at(id);
    memcpy(lo,a.lower.data(),12); memcpy(hi,a.upper.data(),12);
}
void NvFlexGetTriangleMeshBounds(NvFlexLibrary* l,unsigned id,float* lo,float* hi) {
    auto& a=l->assets[1].at(id);
    memcpy(lo,a.lower.data(),12); memcpy(hi,a.upper.data(),12);
}
void NvFlexUpdateConvexMesh(NvFlexLibrary* l,unsigned id,NvFlexBuffer* planes,int n,const float* lo,const float* hi) {
    auto& a=l->assets[0].at(id);
    bounds(a,lo,hi);
    for(int i=0;i<n;++i) a.data.push_back(planes->get<V4>(i));
    ++l->revision;
}
void NvFlexUpdateTriangleMesh(NvFlexLibrary* l,unsigned id,NvFlexBuffer* v,NvFlexBuffer* idx,
                              int nv,int nt,const float* lo,const float* hi) {
    auto& a=l->assets[1].at(id);
    bounds(a,lo,hi);
    std::vector<Triangle> tris;
    auto vertex=[&](int k) {
        int i=idx->get<int>(k);
        if(i<0 || i>=nv) throw std::out_of_range("Invalid mesh index");
        auto p=v->get<V3>(i);
        return V4{p[0],p[1],p[2],0};
    };
    for(int i=0;i<nt;++i) tris.push_back({vertex(i*3),vertex(i*3+1),vertex(i*3+2)});
    buildTree(a.data,tris.data(),nt);
    ++l->revision;
}
void NvFlexUpdateDistanceField(NvFlexLibrary* l,unsigned id,int x,int y,int z,NvFlexBuffer* field) {
    auto& data=l->assets[2].at(id).data;
    size_t count=size_t(x)*y*z;
    if(!field || x<=0 || y<=0 || z<=0 || count>size_t(field->count)) { l->report("Invalid SDF dimensions"); return; }
    data.resize(1+(count+3)/4);
    data[0]={float(x),float(y),float(z),0};
    field->resolve();
    memcpy(data.data()+1,field->data.data(),count*4);
    ++l->revision;
}

void NvFlexSetShapes(NvFlexSolver* s,NvFlexBuffer* geo,NvFlexBuffer* pos,NvFlexBuffer* rot,
                     NvFlexBuffer* oldPos,NvFlexBuffer* oldRot,NvFlexBuffer* flags,int n) {
    struct Shape { V4 pos,rot,oldPos,oldRot,geo; I4 info; };
    auto* l=s->library;
    if(s->revision!=l->revision) {
        std::vector<V4> flat;
        for(auto& group:l->assets) for(auto& entry:group) {
            Asset& a=entry.second;
            a.offset=int(flat.size());
            flat.insert(flat.end(),a.data.begin(),a.data.end());
        }
        s->geometry.upload(flat);
        s->revision=l->revision;
    }
    std::vector<Shape> shapes(n);
    for(int i=0;i<n;++i) {
        Shape& a=shapes[i];
        a.pos=pos->get<V4>(i);
        a.rot=rot->get<V4>(i);
        a.oldPos=item(oldPos,i,a.pos);
        a.oldRot=item(oldRot,i,a.rot);
        a.geo=geo->get<V4>(i);
        int f=flags->get<int>(i), kind=f&7;
        a.info[0]=f;
        if(kind>=3 && kind<=5) {
            auto g=geo->get<NvFlexCollisionGeometry>(i);
            unsigned id=kind==5?g.sdf.field:kind==4?g.triMesh.mesh:g.convexMesh.mesh;
            auto& asset=l->assets[kind-3].at(id);
            a.info[1]=asset.offset;
            a.info[2]=int(asset.data.size());
        }
    }
    s->shapes.upload(shapes);
    s->numShapes=n;
}
