@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read> x: array<vec4f>;
@group(1) @binding(2) var<storage, read> starts: array<i32>;
@group(1) @binding(3) var<storage, read> incident: array<i32>;
@group(1) @binding(4) var<storage, read> faces: array<Face>;
@group(1) @binding(5) var<storage, read> balloons: array<Balloon>;
@group(1) @binding(6) var<storage, read_write> delta: array<vec4f>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=ids[tid];
    if(x[i].w==0.) { return; }
    var sum=vec3f(0);
    for(var k=starts[i];k<starts[i+1];k++) {
        let f=faces[incident[k]];
        if(f.balloon<0) { continue; }
        let a=x[f.a].xyz;
        sum+=cross(x[f.b].xyz-a,x[f.c].xyz-a)*balloons[f.balloon].multiplier;
    }
    delta[i]+=vec4f(limitLength(sum*x[i].w,0.25*s.h),0);
}
