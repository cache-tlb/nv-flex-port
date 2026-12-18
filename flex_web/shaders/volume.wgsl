@group(1) @binding(0) var<storage, read> x: array<vec4f>;
@group(1) @binding(1) var<storage, read> faces: array<Face>;
@group(1) @binding(2) var<storage, read_write> balloons: array<Balloon>;

var<workgroup> values:array<f32,128>;
@compute @workgroup_size(128)
fn main(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) id:u32) {
    let b=i32(group.x); let lane=i32(id);
    if(b>=job.x || s.capacity<1) { return; }
    let config=balloons[b];
    var volume=0.;
    for(var k=lane;k<config.count;k+=128) {
        let f=faces[config.start+k];
        let a=x[f.a].xyz;
        volume+=dot(a,cross(x[f.b].xyz-a,x[f.c].xyz-a));
    }
    values[lane]=volume;
    workgroupBarrier();
    for(var stride=64;stride>0;stride/=2) {
        if(lane<stride) { values[lane]+=values[lane+stride]; }
        workgroupBarrier();
    }
    if(lane==0) { balloons[b].multiplier=(config.volume-values[0])*config.scale; }
}
