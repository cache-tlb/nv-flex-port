@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read> x: array<vec4f>;
@group(1) @binding(2) var<storage, read> projected: array<Projected>;
@group(1) @binding(3) var<storage, read> counts: array<i32>;
@group(1) @binding(4) var<storage, read> neighbors: array<i32>;
@group(1) @binding(5) var<storage, read> tmp: array<vec4f>;
@group(1) @binding(6) var<storage, read> omega: array<vec4f>;
@group(1) @binding(7) var<storage, read_write> vel: array<f32>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=ids[tid];
    if(x[i].w<=0.) { return; }
    var v=tmp[i].xyz;
    if(fluid(projected[i].phase)) {
        var dv=vec3f(0); var eta=vec3f(0); var rho=0.;
        for(var k=0; k<counts[i]; k++) {
        let j=neighbors[i+k*s.capacity];
            if(!fluid(projected[j].phase)) { continue; }
            let r=x[i].xyz-x[j].xyz;
            if(sq(r)==0.) { continue; }
            let w=weight(r)*s.invDensity;
            dv+=w*(projected[j].velocity-projected[i].velocity);
            eta+=gradient(r)*length(omega[j].xyz);
            rho+=w;
        }
        v+=dv*min(s.viscosity*s.dt,1./max(rho,1.));
        v+=(s.vorticity*s.dt*s.dt/s.h)*cross(omega[i].xyz,unit(eta));
        v*=exp(-s.dt*s.surfaceDrag*max(0.,1.-rho));
    }
    v*=exp(-s.dissipation*f32(counts[i])*s.dt);
    let before=vec3f(vel[i*3],vel[i*3+1],vel[i*3+2]);
    v=before+limitLength(v-before,s.maxAccel*s.dt);
    vel[3*i]=v.x; vel[3*i+1]=v.y; vel[3*i+2]=v.z;
}
