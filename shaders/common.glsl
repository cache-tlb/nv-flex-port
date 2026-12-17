layout(local_size_x=128) in;
layout(location=0) uniform int workCount;
layout(std140,binding=0) uniform Sim {
    int capacity, maxNeighbors, maxContacts, hashMask;
    int shapeCount, planeCount, fieldCount, triCount;
    int balloonCount, foamLimit, stepIndex, frameIndex;
    float dt, frameTime, h, cellSize;
    float solidRest, fluidRest, collision, margin;
    float friction, staticFriction, particleFriction, restitution;
    float adhesion, sleepSpeed, maxSpeed, maxAccel;
    float shock, dissipation, damping, buoyancy;
    float drag, lift, cohesion, tension;
    float viscosity, vorticity, pressure, surfaceDrag;
    float anisotropy, axisMin, axisMax, smoothing;
    float foamThreshold, foamBuoyancy, foamDrag, foamLife;
    float ballistic, relax, localRelax, invDensity;
    vec4 gravity, wind;
    vec4 worldPlanes[8];
};
layout(std140,binding=1) uniform GridBounds { vec4 gridOrigin; };
#define READ(k,T,a) layout(std430,binding=k) readonly buffer B##a { T a[]; }
#define WRITE(k,T,a) layout(std430,binding=k) buffer B##a { T a[]; }
#define PARTICLE int tid=int(gl_GlobalInvocationID.x); if(tid>=workCount) return; int i=ids[tid]
#define EACH_NEIGHBOR for(int k=0,j; k<counts[i] && ((j=neighbors[i+k*capacity])>=0); ++k)
const int FLUID=1<<22;
bool fluid(int p) { return (p&FLUID)!=0; }
float sq(vec3 v) { return dot(v,v); }
vec3 unit(vec3 v) { return v*inversesqrt(max(sq(v),1e-24)); }
vec3 limitLength(vec3 v,float m) { return v*min(1.,max(0.,m)*inversesqrt(max(sq(v),1e-24))); }
vec3 rotateQ(vec4 q,vec3 v) { return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
vec3 inverseQ(vec4 q,vec3 v) { return rotateQ(vec4(-q.xyz,q.w),v); }
ivec3 gridCell(vec3 p) { return ivec3(floor((p-gridOrigin.xyz)/cellSize)); }
int bucket(ivec3 c) {
    uvec3 v=uvec3(c)*uvec3(73856093u,19349663u,83492791u);
    return int(v.x^v.y^v.z)&hashMask;
}
float localDivisor(float count) {
    return max(1.,count/(1.+relax));
}
float surfaceWeight(vec3 offset) {
    float q=length(offset)/h;
    return max(0.,1.-q*q*q);
}
float weight(vec3 r) {
    float u=max(1.-length(r)/h,0.);
    return u*u;
}
// Dimensionless gradient w.r.t. r/h. Position corrections are scaled back by h.
vec3 gradient(vec3 r) {
    float u=max(1.-length(r)/h,0.);
    return (-2.*invDensity*u)*unit(r);
}
// Packed into the history buffer so collision detection fits eight SSBO bindings.
struct History { vec3 position; int phase; };
// After projection the same storage holds the velocity before contact impulses.
struct Projected { vec3 velocity; int phase; };
struct Shape {
    vec4 pos,rot,oldPos,oldRot,geo;
    ivec4 info;
};
struct Face { int a,b,c,balloon; };
struct Balloon { int start,count; float target,scale; float multiplier,pad0,pad1,pad2; };
struct Cluster { int start,count; float stiffness,threshold; float creep,pad0,pad1,pad2; };
struct Member { vec3 rest; int particle; };
