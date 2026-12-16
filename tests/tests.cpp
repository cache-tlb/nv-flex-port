#define NOMINMAX
#include <windows.h>
#include <glad/glad.h>
#include <SDL.h>
#include <NvFlexExt.h>
#include <cstdio>
#include <vector>
#include <array>
#include <cmath>
#include <algorithm>
#include <stdexcept>
#include <filesystem>
#include <cstring>

using P=std::array<float,4>;
using V=std::array<float,3>;
static NvFlexLibrary* lib;
static void check(bool ok,const char* message) {
    if(!ok) throw std::runtime_error(message);
}
static bool approx(float a,float b,float tol=1.e-4f) { return std::abs(a-b)<tol; }
static NvFlexParams defaults() {
    NvFlexParams p{};
    p.numIterations=5;
    p.radius=0.2f;
    p.solidRestDistance=0.1f;
    p.fluidRestDistance=0.1f;
    p.collisionDistance=0.05f;
    p.shapeCollisionMargin=0.03f;
    p.solidPressure=1;
    p.buoyancy=1;
    p.maxSpeed=p.maxAcceleration=1.e5f;
    p.relaxationFactor=1;
    p.relaxationMode=eNvFlexRelaxationLocal;
    p.smoothing=0.4f;
    p.anisotropyMin=0.1f; p.anisotropyMax=2; p.anisotropyScale=1;
    p.diffuseLifetime=1;
    return p;
}
template<class T> struct Host {
    NvFlexBuffer* b;
    explicit Host(int n):b(NvFlexAllocBuffer(lib,n,sizeof(T),eNvFlexBufferHost)) {}
    Host(std::initializer_list<T> v):Host(int(v.size())) {
        memcpy(NvFlexMap(b,0),v.begin(),v.size()*sizeof(T)); NvFlexUnmap(b);
    }
    ~Host() { NvFlexFreeBuffer(b); }
    operator NvFlexBuffer*() { return b; }
    T get(int i=0) {
        T value=((T*)NvFlexMap(b,0))[i]; NvFlexUnmap(b); return value;
    }
    void set(int i,T v) { ((T*)NvFlexMap(b,0))[i]=v; NvFlexUnmap(b); }
};
struct Scene {
    NvFlexSolver* s;
    NvFlexParams p=defaults();
    Host<P> x;
    Host<V> v;
    Host<int> phase;
    int count;
    Scene(int n,int foam=0):x(n),v(n),phase(n),count(n) {
        NvFlexSolverDesc d;
        NvFlexSetSolverDescDefaults(&d);
        d.maxParticles=n; d.maxDiffuseParticles=foam;
        s=NvFlexCreateSolver(lib,&d);
        NvFlexSetActiveCount(s,n);
        for(int i=0;i<n;++i) phase.set(i,NvFlexMakePhase(0,0));
    }
    ~Scene() { NvFlexDestroySolver(s); }
    void step(int frames=1) {
        NvFlexSetParticles(s,x,nullptr); NvFlexSetVelocities(s,v,nullptr);
        NvFlexSetPhases(s,phase,nullptr); NvFlexSetParams(s,&p);
        for(int i=0;i<frames;++i) NvFlexUpdateSolver(s,1.f/60.f,1,true);
        NvFlexGetParticles(s,x,nullptr); NvFlexGetVelocities(s,v,nullptr);
        check(glGetError()==GL_NO_ERROR,"GL error during simulation");
        for(int i=0;i<count;++i)
            for(float a:x.get(i)) check(std::isfinite(a),"Invalid position");
    }
};
static void sparse() {
    Scene t(5);
    Host<int> ids{4,2};
    NvFlexSetActive(t.s,ids,nullptr); NvFlexSetActiveCount(t.s,2);
    t.x.set(1,{0,99,0,1}); t.x.set(2,{0,1,0,0}); t.x.set(4,{0,1,0,1});
    t.p.gravity[1]=-9.8f;
    t.step(10);
    check(approx(t.x.get(4)[1],1-9.8f*55/3600) && approx(t.v.get(4)[1],-9.8f/6,0.001f),"Integration");
    check(t.x.get(1)[1]==99 && t.x.get(2)[1]==1,"Fixed/inactive particles");
    Host<P> low(1),high(1);
    NvFlexGetBounds(t.s,low,high);
    check(approx(low.get()[1],t.x.get(4)[1]) && high.get()[1]==1,"Active bounds");
    NvFlexCopyDesc d{4,1,1};
    Host<P> out(2);
    NvFlexGetParticles(t.s,out,&d);
    check(out.get(1)==t.x.get(4),"Partial copy");
    GLuint vbo;
    glGenBuffers(1,&vbo); glBindBuffer(GL_ARRAY_BUFFER,vbo);
    glBufferData(GL_ARRAY_BUFFER,32,nullptr,GL_DYNAMIC_DRAW);
    auto* b=NvFlexRegisterOGLBuffer(lib,vbo,2,16);
    NvFlexGetParticles(t.s,b,&d);
    P result{};
    glGetBufferSubData(GL_ARRAY_BUFFER,16,16,&result);
    check(result==out.get(1),"OpenGL interop");
    NvFlexUnregisterOGLBuffer(b); glDeleteBuffers(1,&vbo);
    Host<P> saved(5);
    NvFlexGetParticles(t.s,saved,nullptr);
    NvFlexUpdateSolver(t.s,1.f/60,1,true);
    NvFlexGetParticles(t.s,out,&d);
    check(saved.get(4)==t.x.get(4) && out.get(1)[1]<saved.get(4)[1],"Deferred snapshots");
    NvFlexTimers timers;
    NvFlexGetTimers(t.s,&timers);
    check(timers.total>0,"Timestamp queries");
}
static void fullTransfers() {
    Scene t(257);
    Host<int> ids{1,254,2};
    t.x.set(1,{0,1,0,1});
    t.x.set(254,{0,2,0,1});
    auto submit=[&](int n) {
        NvFlexSetParticles(t.s,t.x,nullptr);
        NvFlexSetVelocities(t.s,t.v,nullptr);
        NvFlexSetPhases(t.s,t.phase,nullptr);
        NvFlexSetActive(t.s,ids,nullptr);
        NvFlexSetActiveCount(t.s,n);
    };
    auto read=[&]() {
        NvFlexGetParticles(t.s,t.x,nullptr);
        NvFlexGetVelocities(t.s,t.v,nullptr);
    };
    submit(1);
    read();
    check(t.x.get(254)[1]==2,"Inactive data in full copy");
    t.x.set(1,{0,3,0,1});
    t.v.set(254,{0,1,0});
    submit(2);
    NvFlexSetParams(t.s,&t.p);
    NvFlexUpdateSolver(t.s,1.f/60,1,false);
    read();
    check(approx(t.x.get(1)[1],3) && approx(t.x.get(254)[1],2+1.f/60),"CPU edit and emission");
    submit(0);
    t.x.set(254,{0,4,0,1});
    submit(2);
    read();
    check(approx(t.x.get(254)[1],4),"Reactivation");

    Host<P> other{{0,8,0,1}};
    NvFlexCopyDesc partial{0,254,1};
    NvFlexSetParticles(t.s,other,&partial);
    submit(2);
    read();
    check(approx(t.x.get(254)[1],4),"Full upload after another buffer changed GPU data");
    t.x.set(124,{1,5,0,1});
    submit(2);
    read();
    check(t.x.get(124)[1]==5,"Host edit to inactive index");
    NvFlexUpdateSolver(t.s,1.f/60,1,false);
    submit(2);
    read();
    check(approx(t.x.get(254)[1],4),"Old readback must not suppress an upload after simulation");
}
static void springs() {
    Scene t(3);
    t.x.set(0,{0,0,0,0}); t.x.set(1,{0.3f,0,0,1}); t.x.set(2,{0,0.1f,0,1});
    Host<int> idx{0,1,0,2}; Host<float> len{0.2f,0.2f},k{1,-1};
    NvFlexSetSprings(t.s,idx,len,k,2);
    t.step();
    check(approx(t.x.get(1)[0],.2f) && approx(t.x.get(2)[1],.1f),"Distance/tether constraint");
}
static void fluidCloth() {
    int water=NvFlexMakePhase(1,eNvFlexPhaseFluid|eNvFlexPhaseSelfCollide);
    Scene t(6);
    t.p.radius=.1f;
    t.p.solidRestDistance=t.p.fluidRestDistance=.05f;
    t.p.numIterations=1;
    t.x.set(0,{0,0,0,.25f});
    t.x.set(1,{.04f,0,0,1});
    t.phase.set(1,water);
    for(int i=2;i<6;++i) t.x.set(i,{0,.2f,0,0});
    Host<int> idx{0,2,0,3,0,4,0,5};
    Host<float> len{.18f,.3f,.3f,.3f},k{1,-.5f,-.5f,-.5f};
    NvFlexSetSprings(t.s,idx,len,k,4);
    t.step();
    // Four springs (three slack) and one contact share the same divisor.
    check(approx(t.x.get(0)[0],-.0008f,1.e-5f) && approx(t.x.get(0)[1],.008f)
          && approx(t.x.get(1)[0],.048f),"Cloth tether and fluid contact weighting");

    // Solid samples inside the kernel but outside hard contact increase
    // the fluid pressure without contributing to the reported density.
    Scene b(25);
    b.p=t.p;
    b.x.set(0,{0,0,0,1});
    b.phase.set(0,water);
    for(int i=1;i<=16;++i)
        b.x.set(i,{.06f,.0125f*(i%4-1.5f),.0125f*(i/4-1.5f),.25f});
    for(int i=17;i<=24;++i) {
        b.x.set(i,{-.03f,(i%2-.5f)*.03f,((i-17)/2-1.5f)*.025f,1});
        b.phase.set(i,water);
    }
    b.step();
    Host<float> rho(25);
    NvFlexGetDensities(b.s,rho,nullptr);
    check(approx(b.x.get()[0],.0127139f) && approx(rho.get(),.448312f),"Boundary pressure");
}
static void fluidSurface() {
    Scene t(29);
    t.p.radius=.1f;
    t.p.solidRestDistance=t.p.fluidRestDistance=.05f;
    t.p.smoothing=.5f;
    t.p.numIterations=1;
    for(int i=0;i<29;++i) {
        t.phase.set(i,NvFlexMakePhase(0,eNvFlexPhaseFluid|eNvFlexPhaseSelfCollide));
        if(i<27) t.x.set(i,{.05f*(i%3-1),.05f*(i/3%3-1),.05f*(i/9-1),1});
        else t.x.set(i,{1.f+.05f*(i-27),0,0,1});
    }
    t.step();
    Host<P> a(29),b(29),c(29),smoothed(29);
    NvFlexGetSmoothParticles(t.s,smoothed,nullptr);
    NvFlexGetAnisotropy(t.s,a,b,c,nullptr);
    check(approx(smoothed.get(27)[0],1.00625f),"Sparse droplet smoothing");
    for(auto axis:{&a,&b,&c}) {
        check(approx(axis->get(13)[3],.031002f),"Smoothed covariance radius");
        check(approx(axis->get(27)[3],.01f),"Isolated droplet radius");
    }
}
static void pairs() {
    Scene t(3);
    int self=NvFlexMakePhase(0,eNvFlexPhaseSelfCollide);
    t.phase.set(0,self); t.phase.set(1,self);
    t.x.set(0,{-.01f,0,0,1}); t.x.set(1,{.01f,0,0,1}); t.x.set(2,{1,0,0,1});
    t.step();
    check(approx(t.x.get(0)[0],-.05f) && approx(t.x.get(1)[0],.05f),"Contact separation");
    Host<int> counts(3),neighbors(3*96);
    NvFlexGetNeighbors(t.s,neighbors,counts,nullptr,nullptr);
    check(counts.get(0)==1 && neighbors.get(0)==1 && counts.get(2)==0,"Phase and grid filtering");
    Scene mixed(2);
    mixed.x.set(0,{0,0,0,1}); mixed.x.set(1,{.04f,0,0,1});
    mixed.phase.set(1,NvFlexMakePhase(0,eNvFlexPhaseSelfCollide|eNvFlexPhaseFluid));
    mixed.p.numIterations=1; // Match the single contact projection in the CUDA probe.
    mixed.step();
    check(approx(mixed.x.get(1)[0],.07f) && approx(mixed.x.get(0)[0],0.f),"Mixed solid and fluid in one group");
}
static void collision() {
    Scene t(3);
    Host<NvFlexCollisionGeometry> geo(2);
    NvFlexCollisionGeometry box{}; box.box={{1,1,1}}; geo.set(0,box); geo.set(1,box);
    Host<P> pos{{0,0,0,0},{3,0,0,0}},rot{{0,0,0,1},{0,0,0,1}};
    Host<int> flags{NvFlexMakeShapeFlagsWithChannels(eNvFlexShapeBox,false,eNvFlexPhaseShapeChannel0),
                    NvFlexMakeShapeFlags(eNvFlexShapeBox,false)|eNvFlexShapeFlagTrigger};
    NvFlexSetShapes(t.s,geo,pos,rot,pos,rot,flags,2);
    t.phase.set(1,NvFlexMakePhaseWithChannels(1,0,eNvFlexPhaseShapeChannel1));
    t.x.set(0,{0,.5f,0,1}); t.x.set(1,{.5f,0,0,1}); t.x.set(2,{3,.5f,0,1});
    t.p.maxAcceleration=50;
    t.step();
    Host<int> count(3); Host<P> velocities(18);
    NvFlexGetContacts(t.s,nullptr,velocities,nullptr,count);
    check(approx(t.x.get(0)[1],1.05f) && t.v.get(0)[1]<1,"Initial penetration and acceleration cap");
    check(count.get(1)==0 && approx(t.x.get(1)[0],.5f),"Shape channels");
    check(count.get(2)==1 && velocities.get(12)[3]==1 && approx(t.x.get(2)[1],.5f),"Trigger reporting");
}
static void mesh() {
    Scene t(1);
    auto id=NvFlexCreateTriangleMesh(lib);
    Host<P> vertices{{-1,0,-1,0},{0,0,1,0},{1,0,-1,0}};
    Host<int> tri{0,1,2};
    float lo[]={-1,0,-1},hi[]={1,0,1};
    NvFlexUpdateTriangleMesh(lib,id,vertices,tri,3,1,lo,hi);
    NvFlexCollisionGeometry g{}; g.triMesh={{1,1,1},id};
    Host<NvFlexCollisionGeometry> geo{g};
    Host<P> pos{{0,0,0,0}},rot{{0,0,0,1}};
    Host<int> flags{NvFlexMakeShapeFlags(eNvFlexShapeTriangleMesh,false)};
    NvFlexSetShapes(t.s,geo,pos,rot,pos,rot,flags,1);
    t.x.set(0,{0,.02f,0,1}); t.step();
    check(approx(t.x.get()[1],.05f),"Triangle closest point");
    t.x.set(0,{0,.2f,0,1}); t.v.set(0,{0,-30,0});
    t.step();
    check(approx(t.x.get()[1],.05f),"Swept triangle collision");
    NvFlexDestroyTriangleMesh(lib,id);
}
static void rigid() {
    Scene t(4);
    Host<int> offsets{0,4},idx{0,1,2,3};
    Host<V> rest{{-.1f,0,0},{.1f,0,0},{0,-.1f,0},{0,.1f,0}};
    Host<float> stiffness{1.f}; Host<P> q{{0,0,0,1}}; Host<V> c(1);
    NvFlexSetRigids(t.s,offsets,idx,rest,nullptr,stiffness,nullptr,nullptr,q,c,1,4);
    for(int i=0;i<4;++i) {
        auto r=rest.get(i);
        t.x.set(i,{1-r[1]*1.25f,2+r[0],0,1});
    }
    t.step();
    NvFlexGetRigids(t.s,nullptr,nullptr,nullptr,nullptr,nullptr,nullptr,nullptr,q,c);
    check(approx(c.get()[1],2) && approx(std::abs(q.get()[2]),0.707106f,0.002f),"Rigid rotation");
    check(approx(t.x.get(2)[0]-t.x.get(3)[0],.2f,0.001f),"Shape matching");
}
static void volume() {
    Scene t(4);
    Host<int> tri{0,2,1,0,1,3,0,3,2,1,2,3};
    Host<int> first{0},count{4}; Host<float> v{1},p{1.2f},k{1.f/6};
    NvFlexSetInflatables(t.s,first,count,v,p,k,1);
    NvFlexSetDynamicTriangles(t.s,tri,nullptr,4);
    t.x.set(0,{0,0,0,1}); t.x.set(1,{1,0,0,1}); t.x.set(2,{0,1,0,1}); t.x.set(3,{0,0,1,1});
    t.step();
    float scale=t.x.get(1)[0]-t.x.get(1)[1];
    float signedVolume=scale*scale*(scale+3*(t.x.get(1)[1]-t.x.get(0)[0]));
    check(approx(signedVolume,1.2f,.002f),"Inflatable volume");
    Host<V> normals(4);
    NvFlexGetDynamicTriangles(t.s,nullptr,normals,4);
    check(normals.get()[2]<-.95f,"Triangle normals");
}
static void fluid() {
    Scene t(125,16);
    for(int i=0;i<125;++i) {
        t.x.set(i,{.08f*(i%5-2),.08f*(i/5%5-2),.08f*(i/25-2),1});
        t.phase.set(i,NvFlexMakePhase(0,eNvFlexPhaseSelfCollide|eNvFlexPhaseFluid));
    }
    t.p.diffuseThreshold=1.e9f;
    t.step();
    Host<float> densities(125);
    NvFlexGetDensities(t.s,densities,nullptr);
    float rho=densities.get(62);
    printf("PBF center density %.6f, half width %.6f\n",rho,t.x.get(64)[0]);
    check(rho>0.88f && rho<1.12f && t.x.get(64)[0]>.16f && std::abs(t.x.get(62)[0])<.001f,"Pressure relaxation");
    Host<P> a(125),b(125),c(125);
    NvFlexGetAnisotropy(t.s,a,b,c,nullptr);
    auto u=a.get(12),v=b.get(12);
    check(u[3]>0 && v[3]>0 && approx(u[0]*v[0]+u[1]*v[1]+u[2]*v[2],0),"Anisotropic axes");
    Host<P> pos{{1,1,1,0.01f},{2,2,2,1}},vel(2);
    Host<int> cnt(1);
    t.p.diffuseLifetime=2;
    NvFlexSetDiffuseParticles(t.s,pos,vel,2);
    t.step();
    NvFlexGetDiffuseParticles(t.s,pos,vel,cnt);
    check(cnt.get()==1 && approx(pos.get()[0],2),"Diffuse compaction");
    check(approx(pos.get()[3],1.f-1.f/60),"Diffuse lifetime in seconds");
}
static void spray() {
    Scene t(6,16);
    t.p.radius=.1f;
    t.p.fluidRestDistance=t.p.solidRestDistance=.05f;
    t.p.diffuseThreshold=5000;
    t.p.diffuseBallistic=16;
    t.p.diffuseLifetime=2;
    t.p.relaxationFactor=0;
    t.p.numIterations=1;
    constexpr float dt=1.f/60;
    // Same final spacing, but only the separating pair clears the threshold.
    // The other pairs shear or translate together.
    for(int i=0;i<6;++i) {
        t.phase.set(i,NvFlexMakePhase(0,eNvFlexPhaseFluid|eNvFlexPhaseSelfCollide));
        V v=i==2?V{0,1,0}:V{float(i%2==0 || i==5),0,0};
        t.x.set(i,{-.05f*(i%2)-dt*v[0],1.f+i/2-dt*v[1],0,1});
        t.v.set(i,v);
    }
    t.step();
    Host<P> pos(16),vel(16);
    Host<int> count(1);
    NvFlexGetDiffuseParticles(t.s,pos,vel,count);
    check(count.get()==1 && approx(pos.get()[3],2-dt) && approx(vel.get()[0],1-dt)
          && approx(vel.get()[1],0),"Separating free surface spray");

    t.p.diffuseThreshold=1.e9f;
    t.p.collisionDistance=.01f;
    t.p.numPlanes=1;
    t.p.planes[0][1]=1;
    t.p.gravity[1]=-9.8f;
    pos.set(0,{3,.01f,0,1});
    vel.set(0,{3,-1,0,0});
    NvFlexSetDiffuseParticles(t.s,pos,vel,1);
    t.step();
    NvFlexGetDiffuseParticles(t.s,pos,vel,count);
    check(count.get()==1 && approx(pos.get()[1],.01f) && approx(vel.get()[1],.5f-8.8f*dt)
          && approx(vel.get()[0],3*(1-dt)),"Spray rebound at bath plane");
}
static void force() {
    Scene t(1);
    t.x.set(0,{.5f,0,0,1});
    auto* cb=NvFlexExtCreateForceFieldCallback(t.s);
    NvFlexExtForceField f{{0,0,0},1,12,eNvFlexExtModeForce,true};
    NvFlexExtSetForceFields(cb,&f,1);
    t.step();
    check(approx(t.v.get()[0],.1f),"Linear force field");
    NvFlexExtDestroyForceFieldCallback(cb);
}

#include "reference.h"

int main(int argc,char** argv) {
    try {
        SDL_SetMainReady();
        check(SDL_Init(SDL_INIT_VIDEO)==0,SDL_GetError());
        SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION,4);
        SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION,3);
        SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK,SDL_GL_CONTEXT_PROFILE_COMPATIBILITY);
        auto* w=SDL_CreateWindow("Tests",0,0,64,64,SDL_WINDOW_HIDDEN|SDL_WINDOW_OPENGL);
        check(w!=nullptr,"SDL window");
        auto ctx=SDL_GL_CreateContext(w);
        check(ctx && gladLoadGLLoader(SDL_GL_GetProcAddress) && GLAD_GL_VERSION_4_3,"OpenGL 4.3 required");
        lib=NvFlexInit();
        check(lib!=nullptr,"Library");
        printf("GPU: %s\n",NvFlexGetDeviceName(lib));
        for(auto test:{sparse,fullTransfers,springs,fluidCloth,fluidSurface,pairs,collision,mesh,rigid,volume,fluid,spray,force}) test();
        check(glGetError()==GL_NO_ERROR,"Unexpected GL error");
        check(NvFlexGetSolvers(lib,nullptr,0)==0,"Solver leak");
        NvFlexShutdown(lib);
        if(argc==3 && !strcmp(argv[1],"--compare")) compareReference(argv[2]);
        SDL_GL_DeleteContext(ctx);
        SDL_DestroyWindow(w); SDL_Quit();
        puts("All GPU checks passed.");
        return 0;
    } catch(const std::exception& e) {
        fprintf(stderr,"Test failure: %s\n",e.what());
        return 1;
    }
}
