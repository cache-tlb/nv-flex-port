@group(1) @binding(0) var<storage, read> foam: array<vec4f>;
@group(1) @binding(1) var<storage, read> alive: array<i32>;
@group(1) @binding(2) var<storage, read> head: array<i32>;
@group(1) @binding(3) var<storage, read> link: array<i32>;
@group(1) @binding(4) var<storage, read> x: array<vec4f>;
@group(1) @binding(5) var<storage, read> phase: array<i32>;
@group(1) @binding(6) var<storage, read> vel: array<f32>;
@group(1) @binding(7) var<storage, read_write> flow: array<vec4f>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=tid;
    if(i>=alive[0]) { return; }
    let p=foam[i].xyz;
    let cell=gridCell(p);
    var mean=vec3f(0); var w=0.; var n=0.;
    for(var k=0;k<27;k++) {
        let other=cell+vec3i(k%3,(k/3)%3,k/9)-1;
        for(var j=head[bucket(other)];j>=0;j=link[j]) {
            if(!fluid(phase[j]) || sq(x[j].xyz-p)>s.h*s.h) { continue; }
            if(any(gridCell(x[j].xyz)!=other)) { continue; }
            let a=weight(x[j].xyz-p);
            mean+=a*vec3f(vel[3*j],vel[3*j+1],vel[3*j+2]);
            w+=a; n+=1.;
        }
    }
    flow[i]=vec4f(mean/max(w,1e-6),n);
}
