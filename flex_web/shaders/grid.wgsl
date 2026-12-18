@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read> x: array<vec4f>;
@group(1) @binding(2) var<storage, read_write> head: array<atomic<u32>>;
@group(1) @binding(3) var<storage, read_write> link: array<atomic<u32>>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=ids[tid];
    let cell=bucket(gridCell(x[i].xyz));
    // Insert in index order to avoid scheduling-dependent summation order.
    var index=u32(i);
    var other=atomicMin(&head[cell],index);
    while(other!=0xffffffffu && other!=index) {
        let first=min(index,other);
        index=max(index,other);
        other=atomicMin(&link[first],index);
    }
}
