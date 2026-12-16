#include "gl.h"
#include <SDL.h>
#include <fstream>
#include <sstream>
#include <stdexcept>
#include <cstdio>

static std::string load(const std::string& name) {
    char* base=SDL_GetBasePath();
    std::string path=std::string(base?base:"")+"shaders/"+name;
    SDL_free(base);
    std::ifstream file(path);
    if(!file) throw std::runtime_error("Cannot read "+path);
    std::ostringstream source;
    std::string line;
    while(std::getline(file,line)) {
        if(line.find("#include \"")==0)
            source << load(line.substr(10,line.find('"',10)-10));
        else source << line << '\n';
    }
    return source.str();
}

static void check(GLuint obj, bool shader, const std::string& name) {
    GLint ok=0;
    if(shader) glGetShaderiv(obj,GL_COMPILE_STATUS,&ok);
    else glGetProgramiv(obj,GL_LINK_STATUS,&ok);
    if(ok) return;
    char log[8192]{};
    if(shader) glGetShaderInfoLog(obj,sizeof(log),nullptr,log);
    else glGetProgramInfoLog(obj,sizeof(log),nullptr,log);
    fprintf(stderr,"%s\n%s\n",name.c_str(),log);
    throw std::runtime_error("GLSL compilation failed: "+name);
}
static void attach(GLuint program, GLenum type, const std::string& name) {
    std::string text=load(name);
    const char* code=text.c_str();
    GLuint shader=glCreateShader(type);
    glShaderSource(shader,1,&code,nullptr);
    glCompileShader(shader);
    check(shader,true,name);
    glAttachShader(program,shader);
    glDeleteShader(shader);
}
GLuint compute(const std::string& name) {
    GLuint p=glCreateProgram();
    attach(p,GL_COMPUTE_SHADER,name+".comp");
    glLinkProgram(p);
    check(p,false,name);
    return p;
}
GLuint graphics(const std::string& vert, const std::string& frag) {
    GLuint p=glCreateProgram();
    attach(p,GL_VERTEX_SHADER,vert);
    attach(p,GL_FRAGMENT_SHADER,frag);
    glLinkProgram(p);
    check(p,false,frag);
    return p;
}
void Buffer::alloc(size_t size,const void* data) {
    if(!id) glGenBuffers(1,&id);
    glBindBuffer(GL_COPY_WRITE_BUFFER,id);
    bytes=size;
    glBufferData(GL_COPY_WRITE_BUFFER,size?size:16,size?data:nullptr,GL_DYNAMIC_COPY);
    if(!data || !size) clear();
}
void Buffer::clear(int value) const {
    glBindBuffer(GL_COPY_WRITE_BUFFER,id);
    glClearBufferData(GL_COPY_WRITE_BUFFER,GL_R32I,GL_RED_INTEGER,GL_INT,&value);
}
void Buffer::read(void* dst,size_t size,size_t offset) const {
    if(!size) return;
    if(offset+size>bytes) throw std::out_of_range("SSBO read");
    glBindBuffer(GL_COPY_READ_BUFFER,id);
    glGetBufferSubData(GL_COPY_READ_BUFFER,offset,size,dst);
}
void Buffer::write(const void* src,size_t size,size_t offset) {
    if(!size) return;
    if(offset+size>bytes) throw std::out_of_range("SSBO write");
    glBindBuffer(GL_COPY_WRITE_BUFFER,id);
    if(!offset && size==bytes)
        glBufferData(GL_COPY_WRITE_BUFFER,size,src,GL_DYNAMIC_COPY);
    else
        glBufferSubData(GL_COPY_WRITE_BUFFER,offset,size,src);
}
