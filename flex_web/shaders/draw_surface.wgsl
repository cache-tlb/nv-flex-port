// A cooperative 8x8 tile intersects rays with the anisotropic particle.
// Invert the bits of positive depth so the empty buffer can be cleared to 0.
@group(1) @binding(0) var<storage, read> pos:array<vec4f>;
@group(1) @binding(1) var<storage, read> a:array<vec4f>;
@group(1) @binding(2) var<storage, read> b:array<vec4f>;
@group(1) @binding(3) var<storage, read> c:array<vec4f>;
@group(1) @binding(4) var<storage, read_write> nearest:array<atomic<u32>>;
@group(1) @binding(5) var<storage, read_write> optical:array<atomic<u32>>;
@group(1) @binding(6) var solidDepth:texture_depth_2d;
fn index(p:vec2i)->u32 {return u32(p.y)*u32(r.size.x)+u32(p.x);}

@compute @workgroup_size(8,8)
fn splat(@builtin(workgroup_id) tid:vec3u,@builtin(local_invocation_id) local:vec3u) {
    let id=tid.x+32768u*tid.y;
    if(id>=r.surfaceCount) {return;}
    let i=id+r.firstFluid;
    let p=eye(r.camera,pos[i].xyz);
    if(p.z>=-.001) {return;}
    let size=r.size; let projection=r.camera.proj.xy;
    let center=(.5+vec2f(.5,-.5)*projection*p.xy/(-p.z))*size;
    let lane=vec2i(local.xy);
    // Reproduce per-sprite rounding of the reference RGBA8 thickness buffer.
    if(all(center>=vec2f(0)) && all(center<size)){
        let z=depth(-p.z);
        let footprint=2.*r.radius*size.y*projection.y/(-p.z)*sqrt(1.-.4403*.4403);
        let begin=vec2i(max(floor(center-footprint),vec2f(0)));
        let end=vec2i(min(ceil(center+footprint),size));
        for(var y=begin.y+lane.y;y<end.y;y+=8) {
            for(var x=begin.x+lane.x;x<end.x;x+=8) {
                let pixel=vec2i(x,y);
                let delta=vec2f(pixel)+.5-center;
                if(dot(delta,delta)<=footprint*footprint && z<textureLoad(solidDepth,pixel,0)) {
                    atomicAdd(&optical[index(pixel)],1u);
                }
            }
        }
    }
    var lengths=vec3f(a[i].w,b[i].w,c[i].w);
    var basis=mat3x3f(a[i].xyz,b[i].xyz,c[i].xyz);
    if(any(lengths<vec3f(.000001))) {
        lengths=vec3f(r.radius*1.36);
        basis=mat3x3f(vec3f(1,0,0),vec3f(0,1,0),vec3f(0,0,1));
    }
    let radius=max(lengths.x,max(lengths.y,lengths.z));
    let extent=.5*size*projection*radius*(1.+abs(p.xy/p.z))/max(-p.z-radius,.001)+1.;
    let lo=vec2i(clamp(floor(center-extent),vec2f(0),size));
    let hi=vec2i(clamp(ceil(center+extent),vec2f(0),size));
    let inv=transpose(basis)*axes(r.camera);
    let origin=-(inv*p)/lengths;
    for(var y=lo.y+lane.y;y<hi.y;y+=8) {
        for(var x=lo.x+lane.x;x<hi.x;x+=8) {
            let pixel=vec2i(x,y);
            let d=inv*viewRay((vec2f(pixel)+.5)/size)/lengths;
            let denom=dot(d,d);
            let mid=-dot(origin,d)/denom;
            let offset=origin+d*mid;
            let disc=1.-dot(offset,offset);
            if(disc<=0.) {continue;}
            let z=mid-sqrt(disc/denom);
            if(z>.001) {atomicMax(&nearest[index(pixel)],~bitcast<u32>(z));}
        }
    }
}
