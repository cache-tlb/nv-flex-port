struct Camera {
    eye:vec4f, right:vec4f, up:vec4f, back:vec4f,
    // projection scales, near, far
    proj:vec4f
}
struct Render {
    camera:Camera, light:Camera,
    size:vec2f, radius:f32, blur:f32,
    tint:vec4f, spray:vec4f, fog:vec4f,
    ior:f32, diffuseScale:f32, motionScale:f32, ropeRadius:f32,
    surfaceCount:u32, firstFluid:u32, opaque:u32, showDensity:u32,
    palette:array<vec4f,8>, debug:vec4f
}
@group(0) @binding(0) var<uniform> r:Render;
@group(0) @binding(1) var shadow:texture_depth_2d;
@group(0) @binding(2) var compare:sampler_comparison;

fn axes(c:Camera)->mat3x3f {return mat3x3f(c.right.xyz,c.up.xyz,c.back.xyz);}
fn eye(c:Camera,world:vec3f)->vec3f {return transpose(axes(c))*(world-c.eye.xyz);}
fn clip(c:Camera,p:vec3f)->vec4f {
    let z=c.proj.z; let f=c.proj.w;
    return vec4f(c.proj.xy*p.xy,(-p.z-z)*f/(f-z),-p.z);
}
fn depth(z:f32)->f32 {
    let p=r.camera.proj;
    return (z-p.z)*p.w/((p.w-p.z)*z);
}
fn viewRay(uv:vec2f)->vec3f {
    return vec3f((uv*2.-1.)*vec2f(1,-1)/r.camera.proj.xy,-1);
}
fn lightCoord(p:vec3f)->vec3f {
    let q=clip(r.light,eye(r.light,p));
    return q.xyz/q.w*vec3f(.5,-.5,1.)+vec3f(.5,.5,0);
}
fn spot(q:vec3f)->f32 {
    let xy=2.*q.xy-1.;
    return max(.05,1.-smoothstep(.5,1.,dot(xy,xy)));
}
const taps=array<vec2f,12>(vec2f(-.326212,-.405810),vec2f(-.840144,-.073580),
    vec2f(-.695914,.457137),vec2f(-.203345,.620716),vec2f(.962340,-.194983),
    vec2f(.473434,-.480026),vec2f(.519456,.767022),vec2f(.185461,-.893124),
    vec2f(.507431,.064425),vec2f(.89642,.412458),vec2f(-.32194,-.932615),vec2f(-.791559,-.59771));
fn visibility(q:vec3f)->f32 {
    if (any(q.xy<vec2f(0)) || any(q.xy>vec2f(1))) {return 1.;}
    var result=0.;
    for(var i=0;i<8;i++){
        result+=.125*textureSampleCompareLevel(shadow,compare,q.xy+.002*taps[i],q.z);
    }
    return result;
}
const corners=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(1,1),vec2f(1,1),vec2f(-1,1),vec2f(-1,-1));
fn rotate(q:vec4f,v:vec3f)->vec3f {return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v);}
