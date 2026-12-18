@group(1) @binding(0) var<storage, read> x: array<vec4f>;
@group(1) @binding(1) var<storage, read> clusters: array<Cluster>;
@group(1) @binding(2) var<storage, read> members: array<Member>;
@group(1) @binding(3) var<storage, read_write> rotation: array<vec4f>;
@group(1) @binding(4) var<storage, read_write> center: array<f32>;

var<workgroup> partial:array<vec3f,128>;
fn reduce(value:vec3f,lane:i32)->vec3f {
    partial[lane]=value;
    workgroupBarrier();
    for(var stride=64;stride>0;stride/=2) {
        if(lane<stride) { partial[lane]+=partial[lane+stride]; }
        workgroupBarrier();
    }
    let total=partial[0];
    workgroupBarrier();
    return total;
}
fn extractRotation(cov:mat3x3f,inputQ:vec4f)->vec4f {
    var q=normalize(select(inputQ,vec4f(0,0,0,1),dot(inputQ,inputQ)<1e-8));
    for(var k=0;k<4;k++) {
        var omega=vec3f(0); var trace=0.;
        for(var a=0;a<3;a++) {
            let axis=rotateQ(q,identity[a]);
            omega+=cross(axis,cov[a]); trace+=dot(axis,cov[a]);
        }
        let torque=length(omega);
        if(torque<1e-12) { break; }
        let angle=select(torque/abs(trace),1.,abs(trace)<1e-6*torque);
        if(angle<1e-7) { break; }
        let v=omega*(sin(0.5*angle)/torque);
        q=normalize(cos(0.5*angle)*q+vec4f(q.w*v+cross(v,q.xyz),-dot(v,q.xyz)));
    }
    return q;
}
@compute @workgroup_size(128)
fn main(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) id:u32) {
    let r=i32(group.x); let lane=i32(id);
    if(r>=job.x || s.capacity<1) { return; }
    let c=clusters[r];
    var sum=vec3f(0);
    for(var k=lane;k<c.count;k+=128) { sum+=x[members[c.start+k].particle].xyz; }
    let com=reduce(sum,lane)/max(1.,f32(c.count));
    if(lane==0) {
        for(var a=0;a<3;a++) { center[3*r+a]=com[a]; }
    }
    var cov=mat3x3f();
    for(var k=lane;k<c.count;k+=128) {
        let m=members[c.start+k];
        cov+=outer(x[m.particle].xyz-com,m.rest);
    }
    for(var k=0;k<3;k++) { cov[k]=reduce(cov[k],lane); }
    if(lane==0) { rotation[r]=extractRotation(cov,rotation[r]); }
}
