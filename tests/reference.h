#pragma once
// Optional black-box comparison. Only the test process loads the reference
// DLL and only when an explicit path is supplied on the command line.
static void logError(NvFlexErrorSeverity type,const char* msg,const char*,int) {
    if(type==eNvFlexLogError) fprintf(stderr,"Reference: %s\n",msg);
}

struct Backend {
    HMODULE dll;
    template<class T> T bind(T fallback,const char* name) {
        if(!dll) return fallback;
        auto p=GetProcAddress(dll,name);
        check(p!=nullptr,name);
        return reinterpret_cast<T>(p);
    }
#define ENTRY(f) decltype(&NvFlex##f) f=bind(&NvFlex##f,"NvFlex" #f)
    ENTRY(Init); ENTRY(Shutdown); ENTRY(SetSolverDescDefaults); ENTRY(CreateSolver); ENTRY(DestroySolver);
    ENTRY(AllocBuffer); ENTRY(FreeBuffer); ENTRY(Map); ENTRY(Unmap);
    ENTRY(SetActive); ENTRY(SetActiveCount); ENTRY(SetParticles); ENTRY(SetVelocities); ENTRY(SetPhases);
    ENTRY(SetSprings); ENTRY(SetParams); ENTRY(UpdateSolver); ENTRY(GetParticles);
    ENTRY(GetDensities); ENTRY(GetVelocities); ENTRY(SetDynamicTriangles);
#undef ENTRY
    NvFlexLibrary* library;
    explicit Backend(HMODULE m):dll(m) {
        NvFlexInitDesc options{};
        options.deviceIndex=-1;
        library=Init(NV_FLEX_VERSION,logError,&options);
        check(library!=nullptr,"Could not initialize comparison backend");
    }
    ~Backend() { Shutdown(library); }
    struct Metrics { float y,v,width,density; };
    Metrics measure(int mode,float relaxation=1.f) {
        bool water=mode==4 || mode==5 || (mode>=7 && mode<=12) || (mode>=15 && mode<=29);
        int n=water?(mode==10||mode>=15?2:125):(mode==6||mode==13||mode==14)?3:2;
        auto p=defaults();
        p.relaxationFactor=relaxation;
        p.gravity[1]=(mode<2 || mode==5)?-9.8f:0.f;
        p.maxAcceleration=100;
        p.planes[0][1]=1;
        p.numPlanes=mode==1 || mode==5;
        p.numIterations=mode==8 || mode==9 || mode>=15 ? 1:5;
        NvFlexSolverDesc d{};
        SetSolverDescDefaults(&d); d.maxParticles=n;
        auto* s=CreateSolver(library,&d);
        std::vector<NvFlexBuffer*> buffers;
        auto allocate=[&](int stride,int count=0) {
            auto* b=AllocBuffer(library,count?count:n,stride,eNvFlexBufferHost);
            buffers.push_back(b);
            return b;
        };
        auto* positions=allocate(16);
        auto* velocities=allocate(12);
        auto* phases=allocate(4);
        auto* ids=allocate(4);
        auto* density=allocate(4);
        auto* x=(P*)Map(positions,0);
        auto* v=(V*)Map(velocities,0);
        auto* phase=(int*)Map(phases,0);
        auto* active=(int*)Map(ids,0);
        for(int i=0;i<n;++i) {
            float r=mode==4||mode==8?.08f:mode==9?.09f:mode==11?.105f:mode==12?.115f:.1f;
            if(mode>=15) r=mode>=25?.1f:0.02f*(mode-14);
            if(mode>=25 && mode<=29) p.fluidRestDistance=p.solidRestDistance=.01f*(mode-14);
            x[i]=water?P{r*(i%5-2),1+r*(i/5%5),r*(i/25-2),1}:P{.04f*i,1,0,1};
            v[i]={};
            phase[i]=NvFlexMakePhase(0,water?(eNvFlexPhaseSelfCollide|eNvFlexPhaseFluid):mode==2?eNvFlexPhaseSelfCollide:0);
            active[i]=i;
        }
        if(mode==30 || mode==31) phase[1]=NvFlexMakePhase(0,eNvFlexPhaseSelfCollide|(mode==30?eNvFlexPhaseFluid:0));
        if(mode==3) { x[0][3]=0; x[1][0]=.3f; }
        if(n==3) {
            x[0]={0,0,0,1}; x[1]={0,mode==13?.1f:.05f,0,1}; x[2]={0,0,mode==13?.1f:.05f,1};
            p.wind[0]=mode==14?5.f:10.f; p.drag=.06f;
        }
        for(auto* b:buffers) if(b!=density) Unmap(b);
        SetParams(s,&p); SetActive(s,ids,nullptr); SetActiveCount(s,n);
        SetParticles(s,positions,nullptr); SetPhases(s,phases,nullptr); SetVelocities(s,velocities,nullptr);
        if(mode==3) {
            auto* len=allocate(4,1); auto* k=allocate(4,1);
            *(float*)Map(len,0)=.2f; Unmap(len);
            *(float*)Map(k,0)=1; Unmap(k);
            SetSprings(s,ids,len,k,1);
        }
        if(n==3) SetDynamicTriangles(s,ids,nullptr,1);
        int frames=mode==0?10:mode==1?60:mode==5?35:1;
        for(int i=0;i<frames;++i) UpdateSolver(s,1.f/60.f,1,false);
        GetParticles(s,positions,nullptr); GetVelocities(s,velocities,nullptr);
        if(water) GetDensities(s,density,nullptr);
        x=(P*)Map(positions,0); v=(V*)Map(velocities,0);
        float lo=x[0][0],hi=lo,y=0;
        for(int i=0;i<n;++i) { lo=std::min(lo,x[i][0]); hi=std::max(hi,x[i][0]); y+=x[i][1]; }
        Metrics m{y/n,n==3?v[0][0]:v[0][1],hi-lo,0};
        if(water) { m.density=((float*)Map(density,0))[n/2]; Unmap(density); }
        Unmap(positions); Unmap(velocities);
        DestroySolver(s);
        for(auto* b:buffers) FreeBuffer(b);
        return m;
    }
};

static void compareReference(const char* path) {
    auto dll=LoadLibraryExW(std::filesystem::absolute(path).c_str(),nullptr,LOAD_WITH_ALTERED_SEARCH_PATH);
    check(dll!=nullptr,"Cannot load reference DLL");
    {
        Backend gl(nullptr),ref(dll);
        const char* cases[]={"fall","plane","contact","spring","compression","splash","wind","rest","squeeze1","squeeze2","single pair","sparse1","sparse2","wind area","half wind","0.02","0.04","0.06","0.08","0.1","0.12","0.14","0.16","0.18","0.20","rest .55","rest .60","rest .65","rest .70","rest .75","mixed fluid","mixed solid","local zero"};
        printf("case         | meanY, velocity, X extent, density (GL) | (reference)\n");
        for(int i=0;i<int(std::size(cases));++i) {
            int mode=i==32?4:i;
            float relaxation=i==32?0.f:1.f;
            auto a=gl.measure(mode,relaxation),b=ref.measure(mode,relaxation);
            printf("%-12s | %8.5f %8.5f %8.5f %8.5f | %8.5f %8.5f %8.5f %8.5f\n",
                cases[i],a.y,a.v,a.width,a.density,b.y,b.v,b.width,b.density);
            fflush(stdout);
            check(std::isfinite(a.y+a.v+a.width+a.density+b.y+b.v+b.width+b.density),"Non-finite metric");
            if(i<4 || i==30 || i==31) check(approx(a.width,b.width,.002f)&&approx(a.y,b.y,.002f),"Reference mismatch");
            if(i==6 || i==13 || i==14) check(approx(a.v,b.v,.002f),"Aerodynamic drag mismatch");
            if(mode==4 || (i>=7 && i<=12)) check(approx(a.width,b.width,.001f) &&
                approx(a.v,b.v,.002f) && approx(a.density,b.density,.001f),"Fluid compression");
            if(i==5) check(approx(a.width,b.width,.015f) && approx(a.density,b.density,.015f),"Fluid splash");
            if(i>=15 && i<30) check(approx(a.density,b.density,.01f),"Density kernel mismatch");
        }
    }
    FreeLibrary(dll);
}
