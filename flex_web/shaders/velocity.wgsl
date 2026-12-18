@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read_write> x: array<vec4f>;
@group(1) @binding(2) var<storage, read_write> prev: array<History>;
@group(1) @binding(3) var<storage, read> vel: array<f32>;
@group(1) @binding(4) var<storage, read> numContacts: array<i32>;
@group(1) @binding(5) var<storage, read> planes: array<vec4f>;
@group(1) @binding(6) var<storage, read> motion: array<vec4f>;
@group(1) @binding(7) var<storage, read_write> tmp: array<vec4f>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=ids[tid];
    let before=vec3f(vel[3*i],vel[3*i+1],vel[3*i+2]);
    let projected=(x[i].xyz-prev[i].position)/s.dt;
    var rebound=vec3f(0); var impacts=0;
    for(var k=0;k<numContacts[s.capacity+i];k++) {
        let b=i*s.maxContacts+k;
        let plane=planes[b];
        if(dot(plane,vec4f(x[i].xyz,1))>s.collision*1.001) { continue; }
        let rel=motion[b].xyz;
        let incoming=dot(before-rel,plane.xyz);
        if(s.restitution>0. && incoming<0.) {
            rebound-=plane.xyz*(dot(projected-rel,plane.xyz)+s.restitution*incoming);
            impacts++;
        }
    }
    var v=projected+rebound/f32(max(1,impacts));
    if(x[i].w>0. && sq(v)<s.sleepSpeed*s.sleepSpeed) {
        x[i]=vec4f(prev[i].position,x[i].w);
        v-=v.xxx;
    }
    prev[i].position=select(projected,before,x[i].w==0.);
    tmp[i]=vec4f(select(v,before,x[i].w==0.),0);
}
