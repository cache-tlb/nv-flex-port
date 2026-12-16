#include "../ref/FleX/demo/shaders.h"
#include "gl.h"
#include "surface.h"
#include <algorithm>
#include <stdexcept>

// The SDK renderer exposes the skinned mesh and collision geometry separately
// from the cloth. Only these objects block the optical thickness sprites.
extern Mesh* g_mesh;
extern void DrawShapes();

FluidRenderer::FluidRenderer(int width,int height):w(width),h(height) {
    auto allocate=[&](unsigned& tex,GLenum format,int filterMode) {
        glGenTextures(1,&tex);
        glBindTexture(GL_TEXTURE_2D,tex);
        glTexStorage2D(GL_TEXTURE_2D,1,format,w,h);
        glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,filterMode);
        glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,filterMode);
        glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);
        glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);
    };
    allocate(depth,GL_R32UI,GL_NEAREST);
    allocate(thickness,GL_R32UI,GL_NEAREST);
    allocate(mDepthSmoothTex,GL_RG32F,GL_NEAREST);
    allocate(scene,GL_RGBA8,GL_LINEAR);
    glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);
    allocate(shaded,GL_RGBA16F,GL_NEAREST);
    glBindTexture(GL_TEXTURE_2D,0);
    glGenFramebuffers(1,&fbo);
    glBindFramebuffer(GL_FRAMEBUFFER,fbo);
    glFramebufferTexture2D(GL_FRAMEBUFFER,GL_COLOR_ATTACHMENT0,GL_TEXTURE_2D,scene,0);
    if(glCheckFramebufferStatus(GL_FRAMEBUFFER)!=GL_FRAMEBUFFER_COMPLETE)
        throw std::runtime_error("Incomplete scene framebuffer");
    glBindFramebuffer(GL_FRAMEBUFFER,0);
    clearPass=compute("surface_clear");
    splat=compute("splat");
    filter=compute("bilateral");
    lighting=compute("water");
    spheres=compute("spheres");
    present=graphics("present.vert","present.frag");
}
FluidRenderer::~FluidRenderer() {
    GLuint textures[]={depth,thickness,mDepthSmoothTex,scene,shaded,sceneDepth};
    glDeleteTextures(6,textures);
    glDeleteFramebuffers(1,&fbo);
    for(GLuint p:{clearPass,splat,filter,lighting,present,spheres}) glDeleteProgram(p);
}

void FluidRenderer::draw(unsigned target,unsigned pos,const unsigned* axes,unsigned indices,
                         int n,int offset,float radius,float blur,float ior,const float* color,
                         const float* light,const float* lightMatrix,unsigned shadow,bool opaque,unsigned attributes) {
    if(n<=0) return;
    GLfloat view[16],projection[16];
    glGetFloatv(GL_MODELVIEW_MATRIX,view);
    glGetFloatv(GL_PROJECTION_MATRIX,projection);
    bool points=axes==nullptr;
    if(!points) {
        // Keep the resolved scene (including the cloth) for refraction. The
        // thickness pass needs its own depth buffer: testing every sprite
        // against the cloth clips the optical path on folds and at the rim.
        if(!sceneDepth) {
            glGenTextures(1,&sceneDepth);
            glBindTexture(GL_TEXTURE_2D,sceneDepth);
            glTexStorage2D(GL_TEXTURE_2D,1,GL_DEPTH_COMPONENT24,w,h);
            glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);
            glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);
            glBindFramebuffer(GL_DRAW_FRAMEBUFFER,fbo);
            glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER,GL_DEPTH_ATTACHMENT,GL_TEXTURE_2D,sceneDepth,0);
            if(glCheckFramebufferStatus(GL_DRAW_FRAMEBUFFER)!=GL_FRAMEBUFFER_COMPLETE)
                throw std::runtime_error("Incomplete scene depth buffer");
        }
        glBindFramebuffer(GL_READ_FRAMEBUFFER,target);
        glBindFramebuffer(GL_DRAW_FRAMEBUFFER,fbo);
        glBlitFramebuffer(0,0,w,h,0,0,w,h,GL_COLOR_BUFFER_BIT,GL_NEAREST);
        glUseProgram(0);
        glEnable(GL_DEPTH_TEST);
        glDepthMask(GL_TRUE);
        glDisable(GL_CULL_FACE);
        glColorMask(GL_FALSE,GL_FALSE,GL_FALSE,GL_FALSE);
        glClear(GL_DEPTH_BUFFER_BIT);
        if(g_mesh) DrawMesh(g_mesh,Vec3(1.f));
        DrawShapes();
        glColorMask(GL_TRUE,GL_TRUE,GL_TRUE,GL_TRUE);
        glBindFramebuffer(GL_FRAMEBUFFER,target);
    }
    auto pixels=[&]() {
        glDispatchCompute((w+15)/16,(h+15)/16,1);
        glMemoryBarrier(GL_SHADER_IMAGE_ACCESS_BARRIER_BIT|GL_TEXTURE_FETCH_BARRIER_BIT);
    };
    glBindImageTexture(0,depth,0,GL_FALSE,0,GL_READ_WRITE,GL_R32UI);
    glBindImageTexture(1,thickness,0,GL_FALSE,0,GL_READ_WRITE,GL_R32UI);
    glBindImageTexture(2,mDepthSmoothTex,0,GL_FALSE,0,GL_READ_WRITE,GL_RG32F);
    glBindImageTexture(3,shaded,0,GL_FALSE,0,GL_WRITE_ONLY,GL_RGBA16F);
    glUseProgram(clearPass);
    pixels();
    glUseProgram(splat);
    glActiveTexture(GL_TEXTURE0);
    glBindTexture(GL_TEXTURE_2D,sceneDepth);
    glUniform2f(8,projection[10],projection[14]);
    glBindBufferBase(GL_SHADER_STORAGE_BUFFER,0,pos);
    for(int k=0;k<3;++k) glBindBufferBase(GL_SHADER_STORAGE_BUFFER,k+1,points?pos:axes[k]);
    glBindBufferBase(GL_SHADER_STORAGE_BUFFER,4,indices);
    glUniformMatrix4fv(0,1,GL_FALSE,view);
    glUniform2f(4,projection[0],projection[5]);
    glUniform2i(5,n,offset);
    glUniform1f(6,radius);
    for(int pass=0;pass<(points?2:1);++pass) {
        glUniform1i(7,points?pass+1:0);
        glDispatchCompute(std::min(n,32768),(n+32767)/32768,1);
        glMemoryBarrier(GL_SHADER_IMAGE_ACCESS_BARRIER_BIT);
    }
    if(!points) {
        glUseProgram(filter);
        glUniform3f(0,radius,blur,projection[5]);
        pixels();
        glBindImageTexture(2,mDepthSmoothTex,0,GL_FALSE,0,GL_READ_ONLY,GL_RG32F);
    } else glBindBufferBase(GL_SHADER_STORAGE_BUFFER,1,attributes);
    glUseProgram(points?spheres:lighting);
    glActiveTexture(GL_TEXTURE0);
    glBindTexture(GL_TEXTURE_2D,scene);
    glActiveTexture(GL_TEXTURE1);
    glBindTexture(GL_TEXTURE_2D,shadow);
    glUniformMatrix4fv(0,1,GL_FALSE,view);
    glUniformMatrix4fv(4,1,GL_FALSE,lightMatrix);
    glUniform3fv(8,1,light);
    glUniform4fv(points?12:9,points?8:1,color);
    glUniform4f(10,projection[0],projection[5],ior,radius);
    glUniform1i(11,opaque);
    pixels();
    glBindTexture(GL_TEXTURE_2D,0);
    glActiveTexture(GL_TEXTURE0);
    glBindTexture(GL_TEXTURE_2D,shaded);
    glActiveTexture(GL_TEXTURE1);
    glBindTexture(GL_TEXTURE_2D,mDepthSmoothTex);
    glUseProgram(present);
    glUniform2f(0,projection[10],projection[14]);
    glEnable(GL_DEPTH_TEST);
    glDepthMask(GL_TRUE);
    glDisable(GL_BLEND);
    glDisable(GL_CULL_FACE);
    glDrawArrays(GL_TRIANGLES,0,3);
    glUseProgram(0);
    glBindTexture(GL_TEXTURE_2D,0);
    glActiveTexture(GL_TEXTURE0);
    glBindTexture(GL_TEXTURE_2D,0);
    glEnable(GL_CULL_FACE);
}
