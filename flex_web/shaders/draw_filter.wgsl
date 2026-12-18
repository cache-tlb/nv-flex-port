@group(1) @binding(0) var<storage,read> rawDepth:array<u32>;
@group(1) @binding(1) var<storage,read_write> smoothDepth:array<f32>;
var<workgroup> tile:array<f32,676>;

@compute @workgroup_size(16,16)
fn bilateral(@builtin(workgroup_id) group:vec3u, @builtin(global_invocation_id) gid:vec3u,
             @builtin(local_invocation_index) lane:u32) {
    let size=vec2i(r.size);
    let base=vec2i(group.xy)*16-5;
    for(var i=i32(lane);i<676;i+=256) {
        let q=clamp(base+vec2i(i%26,i/26),vec2i(0),size-1);
        let bits=rawDepth[q.y*size.x+q.x];
        tile[i]=select(bitcast<f32>(~bits),0.,bits==0u);
    }
    workgroupBarrier();
    let p=vec2i(gid.xy);
    if(any(p>=size)) {return;}
    let dst=p.y*size.x+p.x;
    let center=(p.y-base.y)*26+p.x-base.x;
    let z=tile[center];
    if(z<=0.) {smoothDepth[dst]=0.;return;}
    let radius=clamp(.5*r.radius*r.size.y*r.camera.proj.y/z,.001,5.);
    let width=i32(ceil(radius));
    let edge=1.+radius-f32(width);
    var total=0.; var support=0.; var sum=0.;
    for(var y=-width;y<=width;y++) {
        for(var x=-width;x<=width;x++) {
            let other=tile[center+26*y+x];
            if(other==0.) {continue;}
            let dz=(other-z)*5.5*max(.01,r.blur);
            let coverage=select(1.,edge,max(abs(x),abs(y))==width);
            let range=exp(-dz*dz)*coverage;
            let w=range*exp(-f32(x*x+y*y)/(radius*radius));
            support+=range; total+=w; sum+=w*other;
        }
    }
    let side=2.*radius+1.;
    smoothDepth[dst]=mix(z,sum/total,support/(side*side));
}
