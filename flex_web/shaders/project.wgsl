@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read_write> x: array<vec4f>;
@group(1) @binding(2) var<storage, read> prev: array<History>;
@group(1) @binding(3) var<storage, read> delta: array<vec4f>;
@group(1) @binding(4) var<storage, read> numContacts: array<i32>;
@group(1) @binding(5) var<storage, read> planes: array<vec4f>;
@group(1) @binding(6) var<storage, read> motion: array<vec4f>;
@group(1) @binding(7) var<storage, read> shapes: array<Shape>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=ids[tid];
    if(x[i].w<=0.) { return; }
    let correction=select(s.relax,1.,s.localRelax>0.)*delta[i].xyz;
    let liquid=fluid(prev[i].phase);
    var p=x[i].xyz+select(limitLength(correction,0.5*s.h),correction,liquid);
    var activePlanes=0;
    for(var k=0;k<numContacts[i];k++) {
        let b=i*s.maxContacts+k;
        let plane=planes[b]; let v=motion[b];
        if(v.w>=0. && (shapes[i32(v.w)].info.x&16)!=0) { continue; }
        if(v.w<0.) { activePlanes|=1<<u32(-v.w-1.); }
        let distanceToPlane=dot(plane,vec4f(p,1));
        let d=distanceToPlane-s.collision;
        if(d<0.) {
            let r=p-prev[i].position-v.xyz*s.dt;
            let t=r-plane.xyz*dot(plane.xyz,r);
            p-=plane.xyz*d+select(limitLength(t,-d*s.friction),t,length(t)<-d*s.staticFriction);
        }
        p-=plane.xyz*(s.adhesion*distanceToPlane);
    }
    for(var k=0;!liquid && k<s.planeCount;k++) {
        if((activePlanes&(1<<u32(k)))!=0) { continue; }
        let plane=s.worldPlanes[k];
        p+=plane.xyz*max(0.,s.collision-dot(plane,vec4f(p,1)));
    }
    x[i]=vec4f(p,x[i].w);
}
