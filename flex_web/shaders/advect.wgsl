@group(1) @binding(0) var<storage, read> pos: array<vec4f>;
@group(1) @binding(1) var<storage, read> vel: array<vec4f>;
@group(1) @binding(2) var<storage, read> alive: array<i32>;
@group(1) @binding(3) var<storage, read> flow: array<vec4f>;
@group(1) @binding(4) var<storage, read_write> dst: array<vec4f>;
@group(1) @binding(5) var<storage, read_write> speed: array<vec4f>;
@group(1) @binding(6) var<storage, read_write> total: array<atomic<i32>>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=tid;
    if(i>=alive[0]) { return; }
    let life=pos[i].w-s.frameTime;
    if(life<=0.) { return; }
    let incoming=vel[i].xyz;
    var v=incoming;
    if(flow[i].w<s.ballistic || flow[i].w==0.) {
        v+=s.frameTime*(s.gravity.xyz-v);
    } else {
        v=mix(v,flow[i].xyz,clamp(s.foamDrag,0.,1.))-s.foamBuoyancy*s.gravity.xyz*s.frameTime;
    }
    var p=pos[i].xyz+v*s.frameTime;
    for(var k=0;k<s.planeCount;k++) {
        let plane=s.worldPlanes[k];
        let gap=dot(plane,vec4f(p,1))-s.collision;
        if(gap<0.) {
            p-=gap*plane.xyz;
            v-=1.5*min(0.,dot(incoming,plane.xyz))*plane.xyz;
        }
    }
    let outIndex=atomicAdd(&total[0],1);
    dst[outIndex]=vec4f(p,life); speed[outIndex]=vec4f(v,vel[i].w);
}
