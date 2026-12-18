@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read> x: array<vec4f>;
@group(1) @binding(2) var<storage, read> start: array<i32>;
@group(1) @binding(3) var<storage, read> edges: array<Edge>;
@group(1) @binding(4) var<storage, read_write> delta: array<vec4f>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=ids[tid];
    if(x[i].w<=0.) { return; }
    var sum=vec3f(0);
    let num=start[i+1]-start[i];
    if(num==0) { return; }
    for(var k=start[i]; k<start[i+1]; k++) {
        let e=edges[k];
        let p=x[e.other];
        let r=x[i].xyz-p.xyz;
        let d2=fma(r.x,r.x,r.y*r.y)+r.z*r.z;
        let d=sqrt(d2);
        if(d<1e-8 || (e.stiffness<0. && d<=e.rest)) { continue; }
        let share=x[i].w/(x[i].w+p.w);
        sum+=share*abs(e.stiffness)*(e.rest-d)*(r*inverseSqrt(d2));
    }
    let pairs=delta[i].w;
    var d=delta[i].xyz+sum;
    if(s.localRelax>0.) {
        d=(delta[i].xyz*localDivisor(pairs)+sum)/localDivisor(pairs+f32(num));
    }
    delta[i]=vec4f(d,pairs+f32(num));
}
