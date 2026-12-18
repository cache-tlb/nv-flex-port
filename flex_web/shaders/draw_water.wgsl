@group(1) @binding(0) var scene:texture_2d<f32>;
@group(1) @binding(1) var sceneDepth:texture_depth_2d;
@group(1) @binding(2) var linear:sampler;
@group(1) @binding(3) var<storage,read> optical:array<u32>;
@group(1) @binding(4) var<storage,read> filtered:array<f32>;

fn index(p:vec2i)->i32 {
    let xy=clamp(p,vec2i(0),vec2i(r.size)-1);
    return xy.y*i32(r.size.x)+xy.x;
}
fn position(p:vec2i,z:f32)->vec3f {return z*viewRay((vec2f(p)+.5)/r.size);}
fn tangent(p:vec2i,step:vec2i,origin:vec3f)->vec3f {
    let loZ=filtered[index(p-step)]; let hiZ=filtered[index(p+step)];
    if(loZ<=0. && hiZ<=0.) {return position(p+step,-origin.z)-origin;}
    if(hiZ<=0. || (loZ>0. && abs(loZ+origin.z)<abs(hiZ+origin.z))) {return origin-position(p-step,loZ);}
    return position(p+step,hiZ)-origin;
}
fn thickness(p:vec2i)->f32 {return min(f32(optical[index(p)])/255.,1.);}
fn pathLength(uv:vec2f,footprint:f32)->f32 {
    if(footprint>1.) {return max(.3,thickness(vec2i(floor(r.size*uv))));}
    let at=r.size*uv-.5; let p=vec2i(floor(at)); let t=fract(at);
    return clamp(mix(mix(thickness(p),thickness(p+vec2i(1,0)),t.x),
        mix(thickness(p+vec2i(0,1)),thickness(p+1),t.x),t.y),.3,1.);
}
@vertex fn screen(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
    return vec4f(vec2f(f32((i<<1u)&2u),f32(i&2u))*2.-1.,0,1);
}
struct Output {@location(0) color:vec4f, @builtin(frag_depth) z:f32}
@fragment fn composite(@builtin(position) pixel:vec4f)->Output {
    let p=vec2i(pixel.xy);
    let opaqueDepth=textureLoad(sceneDepth,p,0);
    let z=select(0.,filtered[index(p)],r.surfaceCount>0u);
    let origin=position(p,select(1.,z,z>0.));
    var n=vec3f(0,0,1);
    if(z>0.) {n=normalize(cross(tangent(p,vec2i(1,0),origin),tangent(p,vec2i(0,-1),origin)));}
    let world=axes(r.camera)*origin+r.camera.eye.xyz;
    let uv=pixel.xy/r.size;
    let bend=vec2f(.75,-1.)*r.ior;
    let refracted=uv+.025*bend*n.xy*smoothstep(.1,.4,world.y);
    let footprint=max(length(dpdxFine(refracted)*r.size),length(dpdyFine(refracted)*r.size));
    if(z<=0. || depth(z)>=opaqueDepth) {return Output(textureLoad(scene,p,0),opaqueDepth);}
    let v=normalize(-origin);
    let ray=reflect(-v,n);
    let reflectedUV=uv+.1*bend*ray.xy/z;
    let q=lightCoord(world+r.light.back.xyz*.15);
    let vis=visibility(q);
    let l=transpose(axes(r.camera))*r.light.back.xyz;
    let absorption=1.-(1.-r.tint.rgb)*(.8*pathLength(refracted,footprint));
    let transmitted=textureSampleLevel(scene,linear,refracted,0).rgb*(absorption*r.tint.a);
    var reflected=textureSampleLevel(scene,linear,reflectedUV,0).rgb*vis*smoothstep(.05,.3,world.y);
    let sky=smoothstep(.15,.25,(axes(r.camera)*ray).y)*vis;
    reflected+=mix(vec3f(.1,.1,.2),vec3f(.12,.24,.48),sky);
    let fresnel=.1+.9*pow(1.-clamp(dot(n,v),0.,1.),3.);
    let specular=1.2*pow(clamp(dot(n,normalize(l+v)),0.,1.),400.);
    let diffuse=(.5+.5*dot(n,l)*spot(q))*max(vis,.4);
    let base=r.tint.rgb*mix(vec3f(.29,.379,.59),vec3f(1),diffuse);
    let color=mix(base,mix(transmitted,reflected,fresnel)+specular,r.tint.a);
    return Output(vec4f(select(color,n*.5+.5,r.opaque!=0u),1),depth(z));
}
