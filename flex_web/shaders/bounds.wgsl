@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read> x: array<vec4f>;
@group(1) @binding(2) var<storage, read_write> bounds: array<vec4f>;

var<workgroup> lower:array<vec3f,128>;
var<workgroup> upper:array<vec3f,128>;
@compute @workgroup_size(128)
fn main(@builtin(local_invocation_index) lane:u32) {
    var lo=vec3f(3e38); var hi=-lo;
    for(var k=i32(lane); k<min(job.x,s.capacity);k+=128) {
        let p=x[ids[k]].xyz;
        lo=min(lo,p); hi=max(hi,p);
    }
    lower[lane]=lo; upper[lane]=hi;
    workgroupBarrier();
    for(var n=64u;n>0u;n/=2u) {
        if(lane<n) {
            lower[lane]=min(lower[lane],lower[lane+n]);
            upper[lane]=max(upper[lane],upper[lane+n]);
        }
        workgroupBarrier();
    }
    if(lane==0u) { bounds[0]=vec4f(lower[0],0); bounds[1]=vec4f(upper[0],0); }
}
