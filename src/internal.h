#pragma once
#include "gl.h"
#include <NvFlexExt.h>
#include <algorithm>
#include <array>
#include <map>
#include <cstring>
#include <cmath>
#include <stdexcept>

using V4=std::array<float,4>;
using V3=std::array<float,3>;
using I4=std::array<int,4>;

struct NvFlexBuffer {
    int count, stride;
    unsigned vbo;
    std::vector<unsigned char> data;
    // Snapshot the result at Get time, and wait for the copy only at Map.
    Buffer staging;
    size_t first=0, limit=0;
    // Tags refer to a particular revision of one solver buffer. No pointer to
    // the solver is retained, so a queued read can outlive its source.
    uint64_t pendingTag=0, savedTag=0;
    std::vector<unsigned char> snapshot;
    void resolve() {
        if(limit>first) {
            staging.read(data.data()+first,limit-first,first);
            if(pendingTag) {
                snapshot.assign(data.begin(),data.begin()+limit);
                savedTag=pendingTag;
                pendingTag=0;
            }
        }
        first=limit=0;
    }
    template<class T> T get(int i) {
        resolve();
        T value{};
        if(i>=0 && i<count && sizeof(T)<=size_t(stride) && !data.empty())
            memcpy(&value,data.data()+size_t(i)*stride,sizeof(T));
        return value;
    }
};
template<class T> T item(NvFlexBuffer* buf,int i,T fallback={}) {
    return buf && i<buf->count ? buf->get<T>(i) : fallback;
}

struct Asset {
    V3 lower{},upper{};
    std::vector<V4> data;
    int offset=0;
};
struct NvFlexLibrary {
    NvFlexErrorCallback error=nullptr;
    void report(const char* message) {
        if(error) error(eNvFlexLogError,message,__FILE__,__LINE__);
    }
    std::vector<NvFlexSolver*> solvers;
    std::map<std::string,GLuint> programs;
    std::map<unsigned,Asset> assets[3];
    unsigned nextId=1, revision=1;
    ~NvFlexLibrary() { for(auto& p:programs) glDeleteProgram(p.second); }
    GLuint program(const std::string& name) {
        auto& p=programs[name];
        if(!p) p=compute(name);
        return p;
    }
};
struct NvFlexExtForceFieldCallback { NvFlexSolver* solver; };
struct NvFlexSolver {
    NvFlexLibrary* library;
    NvFlexSolverDesc desc;
    NvFlexParams params{};
    int n=0, buckets=1, numShapes=0, numFields=0, numRigids=0, numTris=0, numInflatables=0;
    unsigned revision=0, frame=0;
    uint64_t xTag=0, velTag=0, phaseTag=0, idsTag=0;
    Buffer config, ids, identity, x, prev, vel, phase, rest, normals, delta, tmp, aero;
    Buffer head, next, neighbors, counts, lambda, density, curl, smoothed, axes[3];
    Buffer shapes, geometry, contactCount, planes, motion, fields;
    Buffer springStarts, edges, tri, triNormals, triStarts, faces, balloons;
    std::vector<I4> triangles;
    std::vector<std::array<int,2>> ranges;
    struct Spring { int a,b; float length,k; };
    std::vector<Spring> springs;
    bool hasPlasticity=false;
    Buffer rigidNormals,clusterStarts, membership, clusters, local, rotation, center;
    struct Skin { Buffer input,pivots,vertices; unsigned frame=0; };
    std::map<const void*,Skin> skins;
    double emissionClock=0.;
    Buffer foamSample;
    Buffer foam[2], foamVel[2], foamCount[2], bounds;
    NvFlexExtForceFieldCallback* callback=nullptr;
    struct Timer { GLuint query; float NvFlexTimers::*member; };
    std::vector<Timer> stamps;
    NvFlexTimers timers{};
    NvFlexDetailTimer detail{};
    GLuint64 start=0,end=0;
    bool profiling=false;
    explicit NvFlexSolver(NvFlexLibrary*,const NvFlexSolverDesc&);
    ~NvFlexSolver();
    void stamp(float NvFlexTimers::*member);
    void resolve();
    void run(const char* program,int count,std::initializer_list<const Buffer*> buffers,int width=128);
    void step(float dt,int substeps);
};

void releaseFrameProgram();
void transfer(Buffer& gpu, NvFlexBuffer* host,int stride,bool upload,const NvFlexCopyDesc* desc=nullptr);
