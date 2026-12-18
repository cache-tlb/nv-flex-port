@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read> x: array<vec4f>;
@group(1) @binding(2) var<storage, read> starts: array<i32>;
@group(1) @binding(3) var<storage, read> links: array<vec4i>;
@group(1) @binding(4) var<storage, read> members: array<Member>;
@group(1) @binding(5) var<storage, read> rotation: array<vec4f>;
@group(1) @binding(6) var<storage, read> center: array<f32>;
@group(1) @binding(7) var<storage, read_write> delta: array<vec4f>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=ids[tid];
    if(x[i].w<=0.) { return; }
    let n=starts[i+1]-starts[i];
    var sum=vec3f(0);
    for(var k=starts[i];k<starts[i+1];k++) {
        let r=links[k].x;
        let pos=vec3f(center[3*r],center[3*r+1],center[3*r+2]);
        let goal=pos+rotateQ(rotation[r],members[links[k].y].rest);
        sum+=bitcast<f32>(links[k].z)*(goal-x[i].xyz);
    }
    if(n>0) {
        let count=delta[i].w;
        var d=delta[i].xyz+sum;
        if(s.localRelax>0.) {
            d=(delta[i].xyz*localDivisor(count)+sum)/localDivisor(count+f32(n));
        }
        delta[i]=vec4f(d,count);
    }
}
