@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read> x: array<vec4f>;
@group(1) @binding(2) var<storage, read> vel: array<vec4f>;
@group(1) @binding(3) var<storage, read> starts: array<i32>;
@group(1) @binding(4) var<storage, read> incident: array<i32>;
@group(1) @binding(5) var<storage, read> faces: array<Face>;
@group(1) @binding(6) var<storage, read_write> normals: array<vec4f>;
@group(1) @binding(7) var<storage, read_write> aero: array<vec4f>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=ids[tid];
    var normal=vec3f(0); var force=vec3f(0);
    for(var k=starts[i];k<starts[i+1];k++) {
        let f=faces[incident[k]];
        let a=x[f.a].xyz;
        let n=cross(x[f.b].xyz-a,x[f.c].xyz-a);
        normal+=n;
        let v=s.wind.xyz-(vel[f.a].xyz+vel[f.b].xyz+vel[f.c].xyz)/3.;
        let direction=unit(v);
        let size=abs(dot(v,unit(n)));
        let liftAxis=unit(n-direction*dot(n,direction))*sign(dot(v,n));
        force+=size*(s.drag*direction+s.lift*liftAxis);
    }
    if(sq(normal)>1e-18) { normals[i]=vec4f(normalize(normal),0); }
    let samples=max(1.,f32(starts[i+1]-starts[i]));
    aero[i]=vec4f(vel[i].xyz+force*(60.*s.dt*x[i].w/samples),0);
}
