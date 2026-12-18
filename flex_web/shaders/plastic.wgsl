@group(1) @binding(0) var<storage, read> x: array<vec4f>;
@group(1) @binding(1) var<storage, read> prev: array<History>;
@group(1) @binding(2) var<storage, read> clusters: array<Cluster>;
@group(1) @binding(3) var<storage, read_write> members: array<Member>;
@group(1) @binding(4) var<storage, read> rotation: array<vec4f>;
@group(1) @binding(5) var<storage, read> center: array<f32>;

var<workgroup> yielded:atomic<u32>;
@compute @workgroup_size(128)
fn main(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) id:u32) {
    let r=i32(group.x); let lane=i32(id);
    if(r>=job.x || s.capacity<1) { return; }
    let c=clusters[r];
    if(lane==0) { atomicStore(&yielded,0u); }
    workgroupBarrier();
    for(var k=lane;k<c.count;k+=128) {
        let i=members[c.start+k].particle;
        if(sq(x[i].xyz-prev[i].position)>c.threshold) {
            atomicOr(&yielded,1u); break;
        }
    }
    workgroupBarrier();
    if(c.creep<=0. || atomicLoad(&yielded)==0u) { return; }
    let com=vec3f(center[3*r],center[3*r+1],center[3*r+2]);
    let q=rotation[r];
    let retained=c.stiffness*(1.-c.creep);
    for(var k=lane;k<c.count;k+=128) {
        let m=members[c.start+k];
        let local=inverseQ(q,x[m.particle].xyz-com);
        members[c.start+k].rest=mix(local,m.rest,retained);
    }
}
