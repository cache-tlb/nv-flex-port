@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read> x: array<vec4f>;
@group(1) @binding(2) var<storage, read> projected: array<Projected>;
@group(1) @binding(3) var<storage, read> counts: array<i32>;
@group(1) @binding(4) var<storage, read> neighbors: array<i32>;
@group(1) @binding(5) var<storage, read_write> omega: array<vec4f>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=ids[tid];
    var w=vec3f(0); var divergence=0.; var rho=0.;
    if(fluid(projected[i].phase)) {
        for(var k=0; k<counts[i]; k++) {
        let j=neighbors[i+k*s.capacity];
            if(!fluid(projected[j].phase)) { continue; }
            let r=x[j].xyz-x[i].xyz;
            if(sq(r)==0.) { continue; }
            let dv=projected[j].velocity-projected[i].velocity;
            w-=cross(gradient(r),dv);
            if(s.foamLimit>0) {
                let kernel=weight(r);
                rho+=s.invDensity*kernel;
                divergence+=kernel*max(0.,length(dv)+dot(unit(r),dv));
            }
        }
    }
    let source=(45./3.14159265)*divergence*max(0.,1.-2.*rho)/(s.h*s.h*s.h);
    omega[i]=vec4f(w,source);
}
