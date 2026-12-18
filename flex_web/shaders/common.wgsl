// std140-compatible rows, shared by the simulation pipelines.
struct Sim {
    capacity:i32, maxNeighbors:i32, maxContacts:i32, hashMask:i32,
    shapeCount:i32, planeCount:i32, fieldCount:i32, triCount:i32,
    balloonCount:i32, foamLimit:i32, stepIndex:i32, frameIndex:i32,
    dt:f32, frameTime:f32, h:f32, cellSize:f32,
    solidRest:f32, fluidRest:f32, collision:f32, margin:f32,
    friction:f32, staticFriction:f32, particleFriction:f32, restitution:f32,
    adhesion:f32, sleepSpeed:f32, maxSpeed:f32, maxAccel:f32,
    shock:f32, dissipation:f32, damping:f32, buoyancy:f32,
    drag:f32, lift:f32, cohesion:f32, tension:f32,
    viscosity:f32, vorticity:f32, pressure:f32, surfaceDrag:f32,
    anisotropy:f32, axisMin:f32, axisMax:f32, smoothing:f32,
    foamThreshold:f32, foamBuoyancy:f32, foamDrag:f32, foamLife:f32,
    ballistic:f32, relax:f32, localRelax:f32, invDensity:f32,
    gravity:vec4f, wind:vec4f, worldPlanes:array<vec4f,8>
}
@group(0) @binding(0) var<uniform> s:Sim;
@group(0) @binding(1) var<uniform> job:vec4i;
@group(0) @binding(2) var<uniform> gridOrigin:vec4f;
struct History { position:vec3f, phase:i32 }
struct Projected { velocity:vec3f, phase:i32 }
struct Shape { pos:vec4f,rot:vec4f,oldPos:vec4f,oldRot:vec4f,geo:vec4f,info:vec4i }
struct Face { a:i32,b:i32,c:i32,balloon:i32 }
struct Balloon { start:i32,count:i32,volume:f32,scale:f32,multiplier:f32,pad0:f32,pad1:f32,pad2:f32 }
struct Cluster { start:i32,count:i32,stiffness:f32,threshold:f32,creep:f32,pad0:f32,pad1:f32,pad2:f32 }
struct Member { rest:vec3f,particle:i32 }
struct Edge { other:i32,rest:f32,stiffness:f32 }
struct Vertex { pos:vec3f,body:i32,normal:vec4f,joints:vec4i,weight:vec4f }
fn fluid(p:i32)->bool { return (p&0x400000)!=0; }
fn sq(v:vec3f)->f32 { return dot(v,v); }
fn unit(v:vec3f)->vec3f { return v*inverseSqrt(max(sq(v),1e-24)); }
fn limitLength(v:vec3f,m:f32)->vec3f {
    return v*min(1.,max(0.,m)*inverseSqrt(max(sq(v),1e-24)));
}
fn rotateQ(q:vec4f,v:vec3f)->vec3f { return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
fn inverseQ(q:vec4f,v:vec3f)->vec3f { return rotateQ(vec4f(-q.xyz,q.w),v); }
fn gridCell(p:vec3f)->vec3i { return vec3i(floor((p-gridOrigin.xyz)/s.cellSize)); }
fn bucket(c:vec3i)->i32 {
    let u=vec3u(c)*vec3u(73856093,19349663,83492791);
    return i32(u.x^u.y^u.z)&s.hashMask;
}
fn localDivisor(count:f32)->f32 { return max(1.,count/(1.+s.relax)); }
fn surfaceWeight(r:vec3f)->f32 {
    let q=length(r)/s.h;
    return max(0.,1.-q*q*q);
}
fn weight(r:vec3f)->f32 {
    let u=max(1.-length(r)/s.h,0.);
    return u*u;
}
fn gradient(r:vec3f)->vec3f {
    return (-2.*s.invDensity*max(1.-length(r)/s.h,0.))*unit(r);
}
fn outer(a:vec3f,b:vec3f)->mat3x3f { return mat3x3f(a*b.x,a*b.y,a*b.z); }
const identity=mat3x3f(vec3f(1,0,0),vec3f(0,1,0),vec3f(0,0,1));
