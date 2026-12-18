@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read> x: array<vec4f>;
@group(1) @binding(2) var<storage, read> phase: array<i32>;
@group(1) @binding(3) var<storage, read> counts: array<i32>;
@group(1) @binding(4) var<storage, read> neighbors: array<i32>;
@group(1) @binding(5) var<storage, read_write> multipliers: array<vec4f>;
@group(1) @binding(6) var<storage, read_write> density: array<f32>;
@group(1) @binding(7) var<storage, read> normals: array<vec4f>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=ids[tid];
    if(!fluid(phase[i])) {
        multipliers[i]=select(vec4f(0),normals[i],normals[i].w<0.);
        density[i]=0.;
        return;
    }
    var rho=0.; var boundary=0.; var sum=vec3f(0);
    for(var k=0; k<counts[i]; k++) {
        let j=neighbors[i+k*s.capacity];
        let r=x[i].xyz-x[j].xyz;
        if(!fluid(phase[j])) { boundary+=weight(r)*s.invDensity; continue; }
        if(sq(r)==0.) { continue; }
        rho+=weight(r)*s.invDensity;
        sum+=gradient(r);
    }
    density[i]=rho;
    multipliers[i]=vec4f(-sum/(2.*s.invDensity),max(rho+s.pressure*boundary-1.,0.));
}
