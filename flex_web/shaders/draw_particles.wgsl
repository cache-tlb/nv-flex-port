@group(1) @binding(0) var<storage,read> pos:array<vec4f>;
@group(1) @binding(1) var<storage,read> phase:array<u32>;
@group(1) @binding(2) var<storage,read> density:array<f32>;

struct Particle {
    @builtin(position) pixel:vec4f, @location(0) center:vec3f,
    @location(1) @interpolate(flat) id:u32
}
fn billboard(view:Camera,i:u32,vertex:u32)->Particle {
    let p=eye(view,pos[i].xyz);
    let offset=corners[vertex]*r.radius*(1.+abs(p.xy/min(-.01,p.z)))*max(1.,-p.z/max(.01,-p.z-r.radius));
    return Particle(clip(view,p+vec3f(offset,0)),p,i);
}
@vertex fn ball(@builtin(instance_index) i:u32,@builtin(vertex_index) vertex:u32)->Particle {
    return billboard(r.camera,i,vertex);
}
@vertex fn castBall(@builtin(instance_index) i:u32,@builtin(vertex_index) vertex:u32)->Particle {
    return billboard(r.light,i,vertex);
}
fn intersect(p:vec3f,ray:vec3f)->f32 {
    let denom=dot(ray,ray);
    let mid=dot(p,ray)/denom;
    let d=p-ray*mid;
    let disc=r.radius*r.radius-dot(d,d);
    if(disc<=0.) {discard;}
    return mid-sqrt(disc/denom);
}
@fragment fn castDepth(in:Particle)->@builtin(frag_depth) f32 {
    let xy=(in.pixel.xy/2048.*2.-1.)*vec2f(1,-1)/r.light.proj.xy;
    let z=intersect(in.center,vec3f(xy,-1));
    return clip(r.light,vec3f(0,0,-z)).z/z;
}
struct Output {@location(0) color:vec4f,@builtin(frag_depth) z:f32}
@fragment fn sphere(in:Particle)->Output {
    let ray=viewRay(in.pixel.xy/r.size);
    let z=intersect(in.center,ray);
    let world=r.camera.eye.xyz+axes(r.camera)*(z*ray);
    let n=normalize(axes(r.camera)*(z*ray-in.center));
    let l=normalize(r.light.eye.xyz-world);
    let q=lightCoord(world+l*r.radius);
    let vis=textureSampleCompareLevel(shadow,compare,q.xy,q.z);
    let diffuse=clamp(dot(l,n)*.5+.5,0.,1.);
    var color=mix(r.palette[phase[in.id]&7u].rgb*2.,vec3f(1),.1);
    if(r.showDensity!=0u) {color=mix(vec3f(1),vec3f(.1,.2,1.),clamp(density[in.id],0.,1.));}
    let spec=pow(max(dot(n,normalize(l-axes(r.camera)*normalize(ray))),0.),38.);
    let lit=(color*(.075+.9*diffuse*diffuse*mix(.2,1.,vis))+spec*vis*.18)*spot(q);
    return Output(vec4f(pow(lit,vec3f(1./2.2)),1),depth(z));
}

@group(1) @binding(3) var<storage,read> velocity:array<vec4f>;
@group(1) @binding(4) var<storage,read> count:array<u32>;
struct Spray {
    @builtin(position) pixel:vec4f, @location(0) uv:vec2f, @location(1) fade:f32
}
@vertex fn spray(@builtin(instance_index) i:u32,@builtin(vertex_index) vertex:u32)->Spray {
    if(i>=count[0]) {return Spray(vec4f(2,2,2,1),vec2f(0),0);}
    let v=transpose(axes(r.camera))*velocity[i].xyz;
    let p=eye(r.camera,pos[i].xyz);
    let radius=r.radius*r.diffuseScale;
    let life=pos[i].w;
    let spread=mix(2.,1.,min(1.,life*.25));
    var u=vec3f(0,radius*spread,0); var l=vec3f(radius*spread,0,0);
    var fade=1./(spread*spread);
    let speed=length(v)*r.motionScale;
    if(speed>.5) {
        let extent=max(radius,speed*.016);
        fade=min(1.,2.*radius/extent);
        u=normalize(v)*extent; l=normalize(cross(u,vec3f(0,0,-1)))*radius;
    }
    let uv=corners[vertex];
    return Spray(clip(r.camera,p+uv.x*l+uv.y*u),uv,fade*min(1.,life*.125));
}
@fragment fn foam(in:Spray)->@location(0) vec4f {
    let h=max(0.,1.-dot(in.uv,in.uv));
    let alpha=in.fade*h*h;
    return vec4f(vec3f(alpha),alpha);
}
