struct Spring {a:i32,b:i32,rest:f32,stiffness:f32}
@group(1) @binding(0) var<storage,read> x:array<vec4f>;
@group(1) @binding(1) var<storage,read> constraints:array<Spring>;
@group(1) @binding(2) var<storage,read> phase:array<i32>;
@group(1) @binding(3) var<storage,read> threshold:array<f32>;
@group(1) @binding(4) var<storage,read_write> torn:array<atomic<u32>>;
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid:vec3u) {
    let i=i32(gid.x);
    if(i>=job.x || s.capacity<1) {return;}
    let edge=constraints[i];
    let a=x[edge.a]; let b=x[edge.b];
    let k=phase[edge.a]&3;
    let picked=i32(threshold[4]);
    let balloons=threshold[5]>0.;
    if((a.w==0. && !(balloons && picked==edge.a)) || (b.w==0. && !(balloons && picked==edge.b))) {return;}
    if(distance(a.xyz,b.xyz)>threshold[k]*edge.rest) {
        atomicOr(&torn[i/32],1u<<u32(i%32));
    }
}
