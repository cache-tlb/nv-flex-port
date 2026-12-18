@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read> x: array<vec4f>;
@group(1) @binding(2) var<storage, read> projected: array<Projected>;
@group(1) @binding(3) var<storage, read> omega: array<vec4f>;
@group(1) @binding(4) var<storage, read_write> dst: array<vec4f>;
@group(1) @binding(5) var<storage, read_write> speed: array<vec4f>;
@group(1) @binding(6) var<storage, read_write> total: array<atomic<i32>>;

fn random(state:ptr<function,u32>)->f32 {
    var z=*state;
    z^=z<<13; z^=z>>17; z^=z<<5;
    *state=z;
    return f32(z)*(1./4294967296.);
}
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=ids[tid];
    if(!fluid(projected[i].phase) || s.foamLife<=s.frameTime || s.foamThreshold<=0.) { return; }
    let v=projected[i].velocity;
    let energy=sq(v)*omega[i].w;
    if(energy<s.foamThreshold) { return; }
    var seed=u32(i+1)*2654435761u+u32(s.frameIndex)*747796405u;
    let outIndex=atomicAdd(&total[0],1);
    if(outIndex>=s.foamLimit) { atomicMin(&total[0],s.foamLimit); return; }
    let jitter=vec3f(random(&seed),random(&seed),random(&seed))-0.5;
    dst[outIndex]=vec4f(x[i].xyz+0.5*s.fluidRest*jitter,s.foamLife);
    speed[outIndex]=vec4f(v,0);
}
