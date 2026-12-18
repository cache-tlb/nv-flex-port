@group(1) @binding(0) var<storage, read> vertices: array<Vertex>;
@group(1) @binding(1) var<storage, read> rot: array<vec4f>;
@group(1) @binding(2) var<storage, read> center: array<f32>;
@group(1) @binding(3) var<storage, read> x: array<vec4f>;
@group(1) @binding(4) var<storage, read> rest: array<vec4f>;
@group(1) @binding(5) var<storage, read> pivots: array<f32>;
@group(1) @binding(6) var<storage, read_write> outputData: array<vec4f>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=tid;
    let v=vertices[i];
    var position=vec3f(0); var normal=vec3f(0);
    for(var k=0;k<4;k++) {
        let j=v.joints[k];
        if(j<0 || v.weight[k]<=0.) { continue; }
        var r=v.body;
        var anchor:vec3f; var translation:vec3f;
        if(job.y!=0) {
            r+=j;
            anchor=vec3f(pivots[3*j],pivots[3*j+1],pivots[3*j+2]);
            translation=vec3f(center[3*r],center[3*r+1],center[3*r+2]);
        } else {
            anchor=rest[j].xyz;
            translation=x[j].xyz;
        }
        position+=v.weight[k]*(translation+rotateQ(rot[r],v.pos-anchor));
        normal+=v.weight[k]*rotateQ(rot[r],v.normal.xyz);
    }
    outputData[2*i]=vec4f(position,1); outputData[2*i+1]=vec4f(unit(normal),0);
}
