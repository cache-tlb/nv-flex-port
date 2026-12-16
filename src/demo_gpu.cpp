#include "internal.h"
#include "demo_gpu.h"
#include <SDL.h>

void flexSkin(NvFlexSolver* s,const void* key,int n,const void* p,const void* normals,
              const int* indices,const float* weights,int rigidCount,const int* sizes,
              int offset,const void* pivots,int pivotCount) {
    if(n<=0 || !s->numRigids) return;
    auto& skin=s->skins[key];
    if(skin.vertices.id && skin.frame==s->frame) return;
    if(!skin.vertices.id) {
        struct Vertex { V3 pos; int body; V4 normal; I4 joints; V4 weight; };
        static_assert(sizeof(Vertex)==64);
        std::vector<Vertex> input(n);
        int body=0,end=sizes && rigidCount?sizes[0]:n;
        for(int i=0;i<n;++i) {
            while(i>=end && body+1<rigidCount) end+=sizes[++body];
            auto& vertex=input[i];
            memcpy(vertex.pos.data(),(const char*)p+12*i,12);
            if(normals) memcpy(vertex.normal.data(),(const char*)normals+12*i,12);
            vertex.body=pivots?offset:body;
            memcpy(vertex.joints.data(),indices+4*i,16);
            memcpy(vertex.weight.data(),weights+4*i,16);
        }
        skin.input.upload(input);
        skin.pivots.alloc(12*size_t(pivotCount),pivots);
        skin.vertices.alloc(32*size_t(n));
    }
    skin.frame=s->frame;
    GLint program;
    glGetIntegerv(GL_CURRENT_PROGRAM,&program);
    glUseProgram(s->library->program("skin"));
    glUniform1i(1,pivots!=nullptr);
    s->run("skin",n,{&skin.input,&s->rotation,&s->center,&s->x,&s->rest,&skin.pivots,&skin.vertices});
    glMemoryBarrier(GL_VERTEX_ATTRIB_ARRAY_BARRIER_BIT);
    glUseProgram(program);
}
unsigned flexVertexBuffer(NvFlexSolver* s,const void* key) {
    if(!s) return 0;
    auto found=s->skins.find(key);
    return found==s->skins.end()?0:found->second.vertices.id;
}

// The extension has no solver argument and takes host arrays. Apply the
// transform to exactly the supplied span before returning to the caller.
static thread_local std::map<SDL_GLContext,GLuint> framePrograms;
void releaseFrameProgram() {
    auto it=framePrograms.find(SDL_GL_GetCurrentContext());
    if(it!=framePrograms.end()) {
        glDeleteProgram(it->second);
        framePrograms.erase(it);
    }
}
void NvFlexExtMovingFrameApply(NvFlexExtMovingFrame* frame,float* positions,float* velocities,
                               int count,float linear,float angular,float dt) {
    if(count<=0) return;
    GLuint& program=framePrograms[SDL_GL_GetCurrentContext()];
    if(!program) program=compute("frame");
    GLint previous;
    glGetIntegerv(GL_CURRENT_PROGRAM,&previous);
    Buffer x,v;
    x.alloc(size_t(count)*16,positions);
    v.alloc(size_t(count)*12,velocities);
    glUseProgram(program);
    glUniform1i(0,count);
    glUniformMatrix4fv(1,1,GL_FALSE,&frame->delta[0][0]);
    glUniform3fv(5,1,frame->position);
    glUniform3fv(6,1,frame->acceleration);
    glUniform3fv(7,1,frame->omega);
    glUniform3fv(8,1,frame->tau);
    glUniform2f(9,linear,angular);
    glUniform1f(10,dt);
    glBindBufferBase(GL_SHADER_STORAGE_BUFFER,0,x.id);
    glBindBufferBase(GL_SHADER_STORAGE_BUFFER,1,v.id);
    glDispatchCompute(1+(count-1)/128,1,1);
    glMemoryBarrier(GL_BUFFER_UPDATE_BARRIER_BIT);
    x.read(positions,x.bytes);
    v.read(velocities,v.bytes);
    glUseProgram(previous);
}
