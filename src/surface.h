#pragma once
struct FluidRenderer {
    unsigned mDepthSmoothTex = 0, sceneDepth = 0;
    unsigned depth, thickness, scene, fbo, shaded;
    unsigned clearPass, splat, filter, lighting, present, spheres;
    int w, h;
    FluidRenderer(int width, int height);
    ~FluidRenderer();
    void draw(unsigned target, unsigned pos, const unsigned* axes, unsigned indices,
              int n, int offset, float radius, float blur, float ior, const float* color,
              const float* light, const float* lightMatrix, unsigned shadow, bool opaque, unsigned attributes=0);
};
