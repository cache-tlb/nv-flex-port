#include "internal.h"
#include <numeric>
#include <atomic>
#include <cstdio>

NvFlexLibrary* NvFlexInit(int version,NvFlexErrorCallback error,NvFlexInitDesc*) {
    if(version!=NV_FLEX_VERSION || !GLAD_GL_VERSION_4_3) {
        if(error) error(eNvFlexLogError,"Requires Flex 1.2 API and OpenGL 4.3",__FILE__,__LINE__);
        return nullptr;
    }
    auto* library=new NvFlexLibrary;
    library->error=error;
    return library;
}
void NvFlexShutdown(NvFlexLibrary* l) {
    if(!l) return;
    while(!l->solvers.empty()) NvFlexDestroySolver(l->solvers.back());
    releaseFrameProgram();
    delete l;
}
int NvFlexGetVersion() { return NV_FLEX_VERSION; }
const char* NvFlexGetDeviceName(NvFlexLibrary*) { return (const char*)glGetString(GL_RENDERER); }
void NvFlexSetSolverDescDefaults(NvFlexSolverDesc* d) { *d={eNvFlexFeatureModeDefault,0,0,96,6}; }
NvFlexSolver* NvFlexCreateSolver(NvFlexLibrary* l,const NvFlexSolverDesc* d) {
    if(!l || !d || d->maxParticles<0 || d->maxDiffuseParticles<0) return nullptr;
    auto* s=new NvFlexSolver(l,*d);
    l->solvers.push_back(s);
    return s;
}
void NvFlexDestroySolver(NvFlexSolver* s) {
    if(!s) return;
    auto& v=s->library->solvers;
    v.erase(std::remove(v.begin(),v.end(),s),v.end());
    delete s;
}
int NvFlexGetSolvers(NvFlexLibrary* l,NvFlexSolver** out,int n) {
    if(out) std::copy_n(l->solvers.begin(),std::min(n,int(l->solvers.size())),out);
    return int(l->solvers.size());
}
NvFlexLibrary* NvFlexGetSolverLibrary(NvFlexSolver* s) { return s->library; }
void NvFlexGetSolverDesc(NvFlexSolver* s,NvFlexSolverDesc* d) { *d=s->desc; }
void NvFlexGetParams(NvFlexSolver* s,NvFlexParams* p) { *p=s->params; }
void NvFlexSetParams(NvFlexSolver* s,const NvFlexParams* p) { s->params=*p; }
void NvFlexSetActiveCount(NvFlexSolver* s,int n) { s->n=std::clamp(n,0,s->desc.maxParticles); }
int NvFlexGetActiveCount(NvFlexSolver* s) { return s->n; }
void NvFlexUpdateSolver(NvFlexSolver* s,float dt,int steps,bool profile) {
    if(dt<=0 || steps<=0 || !s->n) return;
    s->profiling=profile;
    s->xTag=s->velTag=0;
    s->step(dt,steps);
}
void NvFlexFlush(NvFlexLibrary*) { glFlush(); }
void NvFlexWait(NvFlexLibrary*) { glFinish(); }
// Simulation and rendering use one current GL context and command stream.
void NvFlexAcquireContext(NvFlexLibrary*) {}
void NvFlexRestoreContext(NvFlexLibrary*) {}
void NvFlexComputeWaitForGraphics(NvFlexLibrary*) { glMemoryBarrier(GL_ALL_BARRIER_BITS); }

NvFlexBuffer* NvFlexAllocBuffer(NvFlexLibrary*,int n,int stride,NvFlexBufferType) {
    if(n<0 || stride<=0) return nullptr;
    return new NvFlexBuffer{n,stride,0,std::vector<unsigned char>(size_t(n)*stride)};
}
void NvFlexFreeBuffer(NvFlexBuffer* b) { delete b; }
void* NvFlexMap(NvFlexBuffer* b,int) {
    if(!b) return nullptr;
    b->resolve();
    return b->data.data();
}
void NvFlexUnmap(NvFlexBuffer*) {}
NvFlexBuffer* NvFlexRegisterOGLBuffer(NvFlexLibrary*,int id,int n,int stride) {
    return new NvFlexBuffer{n,stride,unsigned(id),{}};
}
void NvFlexUnregisterOGLBuffer(NvFlexBuffer* b) { delete b; }

void transfer(Buffer& gpu,NvFlexBuffer* host,int stride,bool upload,const NvFlexCopyDesc* d) {
    if(!host || !gpu.bytes) return;
    int src=d?d->srcOffset:0,dst=d?d->dstOffset:0;
    int g=upload?dst:src, b=upload?src:dst;
    int count=std::min(int(gpu.bytes/stride)-g,host->count-b);
    if(d) count=std::min(count,d->elementCount);
    if(count<=0 || src<0 || dst<0) return;
    if(host->stride<stride) throw std::invalid_argument("Invalid buffer stride");
    if(host->vbo) {
        glBindBuffer(GL_COPY_READ_BUFFER,upload?host->vbo:gpu.id);
        glBindBuffer(GL_COPY_WRITE_BUFFER,upload?gpu.id:host->vbo);
        glCopyBufferSubData(GL_COPY_READ_BUFFER,GL_COPY_WRITE_BUFFER,src*stride,dst*stride,count*stride);
    } else if(!upload && stride==host->stride) {
        const size_t begin=size_t(b)*stride, end=begin+size_t(count)*stride;
        if(!host->staging.id) host->staging.alloc(host->data.size());
        // A disjoint interval must not overwrite the gap with stale bytes.
        if(host->limit && (end<host->first || begin>host->limit)) host->resolve();
        host->pendingTag=0;
        glBindBuffer(GL_COPY_READ_BUFFER,gpu.id);
        glBindBuffer(GL_COPY_WRITE_BUFFER,host->staging.id);
        glCopyBufferSubData(GL_COPY_READ_BUFFER,GL_COPY_WRITE_BUFFER,size_t(g)*stride,begin,end-begin);
        host->first=host->limit?std::min(host->first,begin):begin;
        host->limit=std::max(host->limit,end);
    } else {
        host->resolve();
        auto* ptr=host->data.data()+size_t(b)*host->stride;
        if(stride==host->stride) {
            gpu.write(ptr,size_t(count)*stride,g*stride);
        } else {
            std::vector<unsigned char> packed(size_t(count)*stride);
            if(!upload) gpu.read(packed.data(),packed.size(),g*stride);
            for(int i=0;i<count;++i) {
                auto* a=ptr+i*host->stride;
                auto* b=packed.data()+i*stride;
                if(upload) memcpy(b,a,stride); else memcpy(a,b,stride);
            }
            if(upload) gpu.write(packed.data(),packed.size(),g*stride);
        }
    }
}
// Keep the API's full-copy semantics, including inactive particles. A byte
// comparison is valid only if the last snapshot still names this GPU revision.
static void particleTransfer(Buffer& gpu,uint64_t& tag,NvFlexBuffer* host,int stride,
                             bool upload,const NvFlexCopyDesc* d) {
    if(!host || !gpu.bytes) return;
    if(d || host->vbo || host->stride!=stride) {
        if(upload) tag=0;
        transfer(gpu,host,stride,upload,d);
        return;
    }
    const size_t bytes=std::min(host->data.size(),gpu.bytes);
    if(!bytes) return;
    static std::atomic<uint64_t> nextTag{1};
    if(!upload) {
        transfer(gpu,host,stride,false);
        if(!tag) tag=nextTag.fetch_add(1,std::memory_order_relaxed);
        host->pendingTag=tag;
        return;
    }
    host->resolve();
    const unsigned char* data=host->data.data();
    size_t first=0, end=bytes;
    if(tag && host->savedTag==tag && host->snapshot.size()==bytes) {
        const unsigned char* old=host->snapshot.data();
        if(!std::memcmp(old,data,bytes)) return;
        // Most edits are contiguous, e.g. a point picked with the mouse
        // or a batch of newly emitted particles in a preallocated buffer.
        constexpr size_t block=1024;
        while(end-first>=block && !std::memcmp(old+first,data+first,block)) first+=block;
        while(end-first>=block && !std::memcmp(old+end-block,data+end-block,block)) end-=block;
    }
    gpu.write(data+first,end-first,first);
    host->snapshot.resize(bytes);
    std::memcpy(host->snapshot.data()+first,data+first,end-first);
    host->savedTag=tag=nextTag.fetch_add(1,std::memory_order_relaxed);
}

#define GET(Name,buffer,size) \
void NvFlexGet##Name(NvFlexSolver* s,NvFlexBuffer* b,const NvFlexCopyDesc* d) { transfer(s->buffer,b,size,false,d); }
#define BOTH(Name,buffer,size) \
GET(Name,buffer,size) \
void NvFlexSet##Name(NvFlexSolver* s,NvFlexBuffer* b,const NvFlexCopyDesc* d) { transfer(s->buffer,b,size,true,d); }
#define PARTICLE_BUFFER(Name,buffer,size) \
void NvFlexGet##Name(NvFlexSolver* s,NvFlexBuffer* b,const NvFlexCopyDesc* d) { particleTransfer(s->buffer,s->buffer##Tag,b,size,false,d); } \
void NvFlexSet##Name(NvFlexSolver* s,NvFlexBuffer* b,const NvFlexCopyDesc* d) { particleTransfer(s->buffer,s->buffer##Tag,b,size,true,d); }
PARTICLE_BUFFER(Active,ids,4)
PARTICLE_BUFFER(Velocities,vel,12)
PARTICLE_BUFFER(Phases,phase,4)
#undef PARTICLE_BUFFER
BOTH(Normals,normals,16)
BOTH(RestParticles,rest,16)

GET(Densities,density,4)
#undef BOTH
#undef GET
void NvFlexGetParticles(NvFlexSolver* s,NvFlexBuffer* b,const NvFlexCopyDesc* d) {
    particleTransfer(s->x,s->xTag,b,16,false,d);
}
void NvFlexSetParticles(NvFlexSolver* s,NvFlexBuffer* b,const NvFlexCopyDesc* d) {
    particleTransfer(s->x,s->xTag,b,16,true,d);
    if(!s->frame) transfer(s->smoothed,b,16,true,d);
}
void NvFlexGetSmoothParticles(NvFlexSolver* s,NvFlexBuffer* b,const NvFlexCopyDesc* d) {
    transfer(s->smoothed,b,16,false,d);
}
void NvFlexGetAnisotropy(NvFlexSolver* s,NvFlexBuffer* a,NvFlexBuffer* b,NvFlexBuffer* c,const NvFlexCopyDesc* d) {
    transfer(s->axes[0],a,16,false,d); transfer(s->axes[1],b,16,false,d); transfer(s->axes[2],c,16,false,d);
}
void NvFlexGetContacts(NvFlexSolver* s,NvFlexBuffer* p,NvFlexBuffer* v,NvFlexBuffer* i,NvFlexBuffer* c) {
    transfer(s->planes,p,16,false); transfer(s->motion,v,16,false);
    transfer(s->identity,i,4,false);
    NvFlexCopyDesc d{0,0,s->desc.maxParticles};
    transfer(s->contactCount,c,4,false,&d);
}
void NvFlexGetNeighbors(NvFlexSolver* s,NvFlexBuffer* n,NvFlexBuffer* c,NvFlexBuffer* a,NvFlexBuffer* b) {
    transfer(s->neighbors,n,4,false); transfer(s->counts,c,4,false);
    transfer(s->identity,a,4,false); transfer(s->identity,b,4,false);
}
void NvFlexGetBounds(NvFlexSolver* s,NvFlexBuffer* lo,NvFlexBuffer* hi) {
    if(lo) { lo->resolve(); s->bounds.read(lo->data.data(),12); }
    if(hi) { hi->resolve(); s->bounds.read(hi->data.data(),12,16); }
}
void NvFlexGetDiffuseParticles(NvFlexSolver* s,NvFlexBuffer* p,NvFlexBuffer* v,NvFlexBuffer* count) {
    transfer(s->foam[0],p,16,false); transfer(s->foamVel[0],v,16,false); transfer(s->foamCount[0],count,4,false);
}
void NvFlexSetDiffuseParticles(NvFlexSolver* s,NvFlexBuffer* p,NvFlexBuffer* v,int n) {
    n=std::clamp(n,0,s->desc.maxDiffuseParticles);
    NvFlexCopyDesc d{0,0,n};
    transfer(s->foam[0],p,16,true,&d); transfer(s->foamVel[0],v,16,true,&d);
    s->foamCount[0].write(&n,4);
}
NvFlexExtForceFieldCallback* NvFlexExtCreateForceFieldCallback(NvFlexSolver* s) {
    return s->callback=new NvFlexExtForceFieldCallback{s};
}
void NvFlexExtDestroyForceFieldCallback(NvFlexExtForceFieldCallback* cb) {
    if(cb && cb->solver) {
        cb->solver->numFields=0;
        cb->solver->callback=nullptr;
    }
    delete cb;
}
void NvFlexExtSetForceFields(NvFlexExtForceFieldCallback* cb,const NvFlexExtForceField* fields,int n) {
    std::vector<V4> v;
    for(int i=0;i<n;++i) {
        auto& f=fields[i];
        v.push_back({f.mPosition[0],f.mPosition[1],f.mPosition[2],f.mRadius});
        v.push_back({f.mStrength,float(f.mMode),float(f.mLinearFalloff),0});
    }
    cb->solver->fields.upload(v);
    cb->solver->numFields=n;
}

NvFlexSolver::NvFlexSolver(NvFlexLibrary* l,const NvFlexSolverDesc& d):library(l),desc(d) {
    int cap=d.maxParticles, foamCap=d.maxDiffuseParticles;
    desc.maxNeighborsPerParticle=std::max(1,d.maxNeighborsPerParticle);
    desc.maxContactsPerParticle=std::max(1,d.maxContactsPerParticle);
    while(buckets<std::max(1024,2*cap)) buckets*=2;
    std::vector<int> index(cap);
    std::iota(index.begin(),index.end(),0);
    ids.upload(index); identity.upload(index);
    for(Buffer* b:{&x,&prev,&rest,&normals,&delta,&tmp,&aero,&curl,&smoothed,&axes[0],&axes[1],&axes[2]})
        b->alloc(size_t(cap)*16);
    for(Buffer* b:{&phase,&next,&counts,&density}) b->alloc(size_t(cap)*4);
    lambda.alloc(size_t(cap)*16);
    vel.alloc(size_t(cap)*12);
    head.alloc(buckets*4);
    neighbors.alloc(size_t(cap)*desc.maxNeighborsPerParticle*4);
    contactCount.alloc(size_t(cap)*8);
    planes.alloc(size_t(cap)*desc.maxContactsPerParticle*16);
    motion.alloc(planes.bytes);
    shapes.alloc(0); geometry.alloc(0); fields.alloc(0);
    bounds.alloc(32);
    for(int k=0;k<2;++k) {
        foam[k].alloc(size_t(foamCap)*16); foamVel[k].alloc(size_t(foamCap)*16);
        foamCount[k].alloc(4);
    }
    foamSample.alloc(size_t(foamCap)*16);
}
NvFlexSolver::~NvFlexSolver() {
    if(callback) callback->solver=nullptr;
    for(auto& t:stamps) glDeleteQueries(1,&t.query);
}
void NvFlexSolver::stamp(float NvFlexTimers::*member) {
    if(!profiling && member!=nullptr && member!=&NvFlexTimers::total) return;
    GLuint query;
    glGenQueries(1,&query);
    glQueryCounter(query,GL_TIMESTAMP);
    stamps.push_back({query,member});
}
void NvFlexSolver::resolve() {
    if(stamps.empty()) return;
    timers={};
    for(auto& t:stamps) {
        GLuint64 value;
        glGetQueryObjectui64v(t.query,GL_QUERY_RESULT,&value);
        glDeleteQueries(1,&t.query);
        if(!t.member) start=value;
        else if(t.member!=&NvFlexTimers::total) timers.*t.member+=float(value-end)*1e-9f;
        end=value;
    }
    timers.total=float(end-start)*1e-9f;
    stamps.clear();
}
float NvFlexGetDeviceLatency(NvFlexSolver* s,unsigned long long* begin,unsigned long long* end,unsigned long long* freq) {
    s->resolve();
    if(begin) *begin=s->start;
    if(end) *end=s->end;
    if(freq) *freq=1000000000ull;
    return s->timers.total;
}
void NvFlexGetTimers(NvFlexSolver* s,NvFlexTimers* out) { s->resolve(); *out=s->timers; }
int NvFlexGetDetailTimers(NvFlexSolver* s,NvFlexDetailTimer** out) {
    static char label[]="OpenGL Compute";
    s->resolve();
    s->detail={label,s->timers.total};
    *out=&s->detail;
    return 1;
}
void NvFlexSolver::run(const char* name,int count,std::initializer_list<const Buffer*> buffers,int width) {
    if(count<=0) return;
    glUseProgram(library->program(name));
    glUniform1i(0,count);
    GLuint binding=0;
    for(auto* b:buffers) glBindBufferBase(GL_SHADER_STORAGE_BUFFER,binding++,b->id);
    glDispatchCompute(1+(count-1)/width,1,1);
    glMemoryBarrier(GL_SHADER_STORAGE_BARRIER_BIT|GL_BUFFER_UPDATE_BARRIER_BIT);
}
