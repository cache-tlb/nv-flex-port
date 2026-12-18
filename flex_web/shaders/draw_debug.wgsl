struct Edge { other:u32,rest:f32,stiffness:f32 }
@group(1) @binding(0) var<storage,read> pos:array<vec4f>;
@group(1) @binding(1) var<storage,read> offset:array<u32>;
@group(1) @binding(2) var<storage,read> edges:array<Edge>;

struct Line { @builtin(position) p:vec4f, @location(0) color:vec4f }
@vertex fn spring(@builtin(vertex_index) k:u32, @builtin(instance_index) i:u32)->Line {
    let edge=edges[i];
    let tether=r.debug.x==2.;
    var lo=0u; var hi=arrayLength(&offset)-1u;
    while(hi>lo+1u) {
        let mid=(lo+hi)/2u;
        if(offset[mid]<=i) {lo=mid;} else {hi=mid;}
    }
    if(edge.other<=lo || tether!=(edge.stiffness<0.)) {
        return Line(vec4f(2,2,2,1),vec4f(0));
    }
    let world=pos[select(lo,edge.other,k==1u)].xyz;
    return Line(clip(r.camera,eye(r.camera,world)),select(vec4f(0,0,1,.8),vec4f(0,1,0,.8),tether));
}
@vertex fn field(@builtin(vertex_index) i:u32)->Line {
    let angle=6.2831853*f32((i%40u+1u)/2u)/20.;
    let u=select(vec3f(1,0,0),vec3f(0,0,1),i>=40u);
    let p=vec3f(r.debug.yz,0)+r.debug.w*(u*sin(angle)+vec3f(0,cos(angle),0));
    return Line(clip(r.camera,eye(r.camera,p)),vec4f(1));
}
@fragment fn line(in:Line)->@location(0) vec4f {return in.color;}
