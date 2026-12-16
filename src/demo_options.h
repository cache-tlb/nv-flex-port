#pragma once
#include <direct.h>
#include <stdexcept>
#include <string>
#include <vector>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <glad/glad.h>

struct DemoOptions {
    int interval=0, samples=0, emitAfter=-1;
    double cpu=0,wait=0,render=0;
    void timing(float update,float sync,float draw) {
        if(interval && frames>=10) { cpu+=update; wait+=sync; render+=draw; samples++; }
    }
    void measure(int step,int n,const int* ids,const float* x,const float* v,const int* phase,int foam) {
        if(!interval || (step%interval && step!=limit-1 && step!=1 && step!=5)) return;
        double speed2=0,maxV=0,center[3]{}, top=-1.e10, bottom=1.e10, left=1.e10, right=-1.e10;
        double solidY[3]{}; int solids[3]{},particles=0,nearFloor=0;
        for(int k=0;k<n;++k) {
            int i=ids[k], group=phase[i]&0xfffff;
            if(!(phase[i]&eNvFlexPhaseFluid)) {
                if(group<3) { solidY[group]+=x[4*i+1]; solids[group]++; }
                continue;
            }
            ++particles;
            auto p=x+4*i;
            if(p[1]<.1f) ++nearFloor;
            if(p[0]<left) left=p[0];
            if(p[0]>right) right=p[0];
            if(p[1]<bottom) bottom=p[1];
            if(p[1]>top) top=p[1];
            double a=0;
            for(int c=0;c<3;++c) { center[c]+=p[c]; a+=v[3*i+c]*v[3*i+c]; }
            speed2+=a;
            if(a>maxV) maxV=a;
        }
        double div=particles?1./particles:0.;
        for(int i=0;i<3;++i) if(solids[i]) solidY[i]/=solids[i];
        printf("step=%d fluid=%d rms=%.6f vmax=%.5f width=%.4f height=%.4f meanY=%.4f rigidY=%.4f,%.4f,%.4f foam=%d nearFloor=%d\n",
            step,particles,sqrt(speed2*div),sqrt(maxV),particles?right-left:0.,particles?top-bottom:0.,center[1]*div,
            solidY[0],solidY[1],solidY[2],foam,nearFloor);
    }
    int limit = 0, frames = 0, from = -1;
    bool audit = false, foam = false, emit = false, hidden = false, surface = false, clean = false, found = false, list = false;
    std::string scene, screenshot;
    void init(int argc, char** argv) {
        SDL_SetMainReady();
        for (int i = 1; i < argc; ++i) {
            std::string arg = argv[i];
            if (arg.find("-metrics=") == 0) interval=std::stoi(arg.substr(9));
            if (arg == "-audit") audit = true;
            if (arg == "-foam") foam = true;
            if (arg == "-emit") emit = true;
            if (arg.find("-emit-after=") == 0) emitAfter=std::stoi(arg.substr(12));
            if (arg == "-hidden") hidden = true;
            if (arg == "-surface") surface = true;
            if (arg == "-clean") clean = true;
            if (arg == "-list") list = true;
            if (arg.find("-from=") == 0) from = std::stoi(arg.substr(6));
            if (arg.find("-scene=") == 0) scene = arg.substr(7);
            if (arg.find("-frames=") == 0) limit = std::stoi(arg.substr(8));
            if (arg.find("-screenshot=") == 0) {
                char* path=_fullpath(nullptr,arg.c_str()+12,0);
                if(!path) throw std::runtime_error("Invalid screenshot path");
                screenshot=path;
                std::free(path);
            }
        }
        if (hidden && limit <= 0 && !list) limit = 1;
        char* base = SDL_GetBasePath();
        if (!base) throw std::runtime_error(SDL_GetError());
        int result=_chdir(base);
        SDL_free(base);
        if(result) throw std::runtime_error("Cannot access the demo directory");
        setvbuf(stdout, nullptr, _IONBF, 0);
    }
    void match(int i, const char* name, int& selected) {
        if (list) printf("%d  %s\n", i, name);
        if (!found && !scene.empty() && (std::to_string(i) == scene || std::string(name).find(scene) == 0)) {
            selected = i;
            found = true;
        }
    }
    void check() {
        if (list) std::exit(0);
        if (!scene.empty() && !found) { fprintf(stderr, "Unknown scene %s\n", scene.c_str()); std::exit(2); }
    }
    bool done() const { return limit > 0 && frames >= limit; }
    void frame(int w, int h, NvFlexSolver* solver) {
        ++frames;
        if (!done()) return;
        if(samples) printf("avg_cpu_ms=%.4f avg_wait_ms=%.4f avg_render_ms=%.4f samples=%d\n",
            cpu*1.e3/samples,wait*1.e3/samples,render*1.e3/samples,samples);
        int count = NvFlexGetActiveCount(solver);
        NvFlexSolverDesc desc;
        NvFlexGetSolverDesc(solver, &desc);
        auto* positions = NvFlexAllocBuffer(NvFlexGetSolverLibrary(solver),desc.maxParticles,16,eNvFlexBufferHost);
        auto* active = NvFlexAllocBuffer(NvFlexGetSolverLibrary(solver),desc.maxParticles,4,eNvFlexBufferHost);
        NvFlexGetParticles(solver,positions,nullptr);
        NvFlexGetActive(solver,active,nullptr);
        auto* x = (float*)NvFlexMap(positions,0);
        auto* ids = (int*)NvFlexMap(active,0);
        double sum = 0;
        for (int k=0; k<count; ++k) {
            int i=ids[k];
            if (i<0 || i>=desc.maxParticles || !std::isfinite(x[4*i]+x[4*i+1]+x[4*i+2])) {
                fprintf(stderr,"Invalid particle %d\n",i);
                std::exit(3);
            }
            sum+=x[4*i+1];
        }
        NvFlexUnmap(positions); NvFlexUnmap(active);
        NvFlexFreeBuffer(positions); NvFlexFreeBuffer(active);
        printf("frames=%d active=%d meanY=%.6f\n",frames,count,count?sum/count:0);
        if (!screenshot.empty()) {
            std::vector<unsigned char> pixels(w*h*4);
            glReadBuffer(GL_BACK);
            glReadPixels(0,0,w,h,GL_RGBA,GL_UNSIGNED_BYTE,pixels.data());
            SDL_Surface* s = SDL_CreateRGBSurface(0,w,h,32,0xff,0xff00,0xff0000,0);
            if (!s) throw std::runtime_error(SDL_GetError());
            for(int y=0;y<h;++y)
                memcpy((char*)s->pixels+y*s->pitch, pixels.data()+4*w*(h-y-1),4*w);
            if (SDL_SaveBMP(s,screenshot.c_str())) throw std::runtime_error(SDL_GetError());
            SDL_FreeSurface(s);
        }
        GLenum error = glGetError();
        if (error) { fprintf(stderr,"GL error 0x%x\n",error); std::exit(4); }
    }
};
static DemoOptions demoOptions;
