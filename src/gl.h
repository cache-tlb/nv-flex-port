#pragma once
#include <glad/glad.h>
#include <vector>
#include <string>
#include <cstddef>

GLuint compute(const std::string& name);
GLuint graphics(const std::string& vert, const std::string& frag);

struct Buffer {
    GLuint id = 0;
    size_t bytes = 0;
    Buffer() = default;
    Buffer(const Buffer&) = delete;
    Buffer& operator=(const Buffer&) = delete;
    ~Buffer() { if (id) glDeleteBuffers(1,&id); }
    void alloc(size_t size, const void* data = nullptr);
    void clear(int value = 0) const;
    void read(void* dest, size_t size, size_t offset=0) const;
    void write(const void* src, size_t size, size_t offset=0);
    template<class T> void upload(const std::vector<T>& v) { alloc(v.size()*sizeof(T), v.data()); }
    void swap(Buffer& b) { std::swap(id,b.id); std::swap(bytes,b.bytes); }
};
