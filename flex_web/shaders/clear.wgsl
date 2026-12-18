@group(1) @binding(0) var<storage,read_write> head:array<i32>;
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=tid;
    head[i]=-1;
}
