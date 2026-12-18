@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read> x: array<vec4f>;
@group(1) @binding(2) var<storage, read> head: array<i32>;
@group(1) @binding(3) var<storage, read> link: array<i32>;
@group(1) @binding(4) var<storage, read> phase: array<i32>;
@group(1) @binding(5) var<storage, read> rest: array<vec4f>;
@group(1) @binding(6) var<storage, read_write> counts: array<i32>;
@group(1) @binding(7) var<storage, read_write> neighbors: array<i32>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=ids[tid];
    let base=gridCell(x[i].xyz);
    var n=0;
    for(var b=0;b<27 && n<s.maxNeighbors;b++) {
        let cell=base+vec3i(b%3,(b/3)%3,b/9)-1;
        for(var j=head[bucket(cell)];j>=0 && n<s.maxNeighbors;j=link[j]) {
            if(i==j || sq(x[i].xyz-x[j].xyz)>s.cellSize*s.cellSize) { continue; }
            if(any(cell!=gridCell(x[j].xyz))) { continue; }
            if(((phase[i]^phase[j])&0xfffff)==0) {
                if((phase[i]&0x100000)==0) { continue; }
                if((phase[i]&0x200000)!=0 && sq(rest[i].xyz-rest[j].xyz)<s.h*s.h) { continue; }
            }
            neighbors[i+s.capacity*n]=j;
            n++;
        }
    }
    counts[i]=n;
}
