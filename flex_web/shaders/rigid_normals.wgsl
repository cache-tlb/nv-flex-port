@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read> starts: array<i32>;
@group(1) @binding(2) var<storage, read> links: array<vec4i>;
@group(1) @binding(3) var<storage, read> rotation: array<vec4f>;
@group(1) @binding(4) var<storage, read> localNormals: array<vec4f>;
@group(1) @binding(5) var<storage, read_write> normals: array<vec4f>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=ids[tid];
    var n=vec3f(0); var sdf=0.;
    for(var k=starts[i];k<starts[i+1];k++) {
        let entry=links[k].xy;
        sdf=min(sdf,localNormals[entry.y].w);
        n+=rotateQ(rotation[entry.x],localNormals[entry.y].xyz);
    }
    if(sq(n)>1e-12) { normals[i]=vec4f(unit(n),min(sdf,-1e-6)); }
}
