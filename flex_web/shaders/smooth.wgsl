@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read> x: array<vec4f>;
@group(1) @binding(2) var<storage, read> phase: array<i32>;
@group(1) @binding(3) var<storage, read> counts: array<i32>;
@group(1) @binding(4) var<storage, read> neighbors: array<i32>;
@group(1) @binding(5) var<storage, read_write> smoothed: array<vec4f>;
@group(1) @binding(6) var<storage, read_write> normals: array<vec4f>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=ids[tid];
    let p=x[i].xyz;
    var sum=vec3f(0); var normal=vec3f(0); var w=0.;
    if(fluid(phase[i])) {
        for(var k=0; k<counts[i]; k++) {
        let j=neighbors[i+k*s.capacity];
            let r=x[j].xyz-p;
            let a=surfaceWeight(r);
            sum+=a*r; normal+=gradient(r); w+=a;
        }
        normals[i]=vec4f(unit(normal),0);
    }
    smoothed[i]=vec4f(p+s.smoothing*sum/max(w,3.5),x[i].w);
}
