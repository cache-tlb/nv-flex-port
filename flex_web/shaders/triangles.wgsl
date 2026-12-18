@group(1) @binding(0) var<storage, read> x: array<vec4f>;
@group(1) @binding(1) var<storage, read> faces: array<Face>;
@group(1) @binding(2) var<storage, read_write> triNormal: array<f32>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=tid;
    let f=faces[i]; let a=x[f.a].xyz;
    let n=unit(cross(x[f.b].xyz-a,x[f.c].xyz-a));
    for(var k=0;k<3;k++) { triNormal[3*i+k]=n[k]; }
}
