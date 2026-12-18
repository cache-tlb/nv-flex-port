@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read_write> x: array<vec4f>;
@group(1) @binding(2) var<storage, read_write> prev: array<History>;
@group(1) @binding(3) var<storage, read_write> vel: array<f32>;
@group(1) @binding(4) var<storage, read> phase: array<i32>;
@group(1) @binding(5) var<storage, read> fields: array<vec4f>;
@group(1) @binding(6) var<storage, read_write> link: array<i32>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=ids[tid];
    link[i]=-1;
    var p=x[i];
    prev[i]=History(p.xyz,phase[i]);
    if(p.w<=0.) { return; }
    var v=vec3f(vel[3*i],vel[3*i+1],vel[3*i+2]);
    v+=s.gravity.xyz*select(1.,s.buoyancy,fluid(phase[i]))*s.dt;
    for(var k=0;k<s.fieldCount;k++) {
        let f=fields[2*k]; let cfg=fields[2*k+1];
        let r=p.xyz-f.xyz;
        if(length(r)>=f.w) { continue; }
        var factor=0.;
        if(cfg.y<0.5) { factor=s.dt*p.w; }
        else if(s.stepIndex==0) { factor=select(1.,p.w,cfg.y<1.5); }
        v+=factor*unit(r)*cfg.x*(1.-cfg.z*length(r)/f.w);
    }
    v=limitLength(v*exp(-s.dt*s.damping),s.maxSpeed);
    x[i]=vec4f(p.xyz+s.dt*v,p.w);
    vel[3*i]=v.x; vel[3*i+1]=v.y; vel[3*i+2]=v.z;
}
