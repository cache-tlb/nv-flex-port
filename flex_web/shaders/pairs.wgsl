@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read> x: array<vec4f>;
@group(1) @binding(2) var<storage, read> prev: array<vec4f>;
@group(1) @binding(3) var<storage, read> phase: array<i32>;
@group(1) @binding(4) var<storage, read> counts: array<i32>;
@group(1) @binding(5) var<storage, read> neighbors: array<i32>;
@group(1) @binding(6) var<storage, read> multipliers: array<vec4f>;
@group(1) @binding(7) var<storage, read_write> delta: array<vec4f>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=ids[tid];
    if(x[i].w<=0.) { delta[i]=vec4f(0); return; }
    var dp=vec3f(0); var contact=vec3f(0); var attraction=vec3f(0);
    var curvature=vec3f(0); var num=0.; var fluidNeighbors=0.;
    let w=x[i].w; let fi=fluid(phase[i]);
    let rest=clamp(s.fluidRest/s.h,0.15,1.);
    for(var k=0; k<counts[i]; k++) {
        let j=neighbors[i+k*s.capacity];
        let r=x[i].xyz-x[j].xyz;
        let d=length(r);
        if(d>s.h) { continue; }
        let fj=fluid(phase[j]);
        var dir=vec3f(select(1.,-1.,i<j),0.,0.);
        if(d>0.) { dir=r/d; }
        if(fi && fj) {
            if(d==0.) { continue; }
            let q=d/s.h;
            dp+=dir*(1.-q)*(multipliers[i].w+multipliers[j].w);
            let force=(1.-q)*(q-rest)*(rest+(1.+rest)*q)/(rest*rest);
            if(((phase[i]^phase[j])&0xfffff)==0) { attraction-=dir*force; }
            curvature+=multipliers[i].xyz-multipliers[j].xyz;
            fluidNeighbors+=1.;
            continue;
        }
        let gap=s.solidRest;
        var overlap=gap-d;
        if(gap>0. && overlap>=0.) {
            let a=multipliers[i]; let b=multipliers[j];
            let depth=-min(a.w,b.w);
            if(depth>0.) {
                let normal=select(b.xyz,-a.xyz,a.w<=b.w);
                if(depth>gap) { dir=normal; overlap=depth; }
                else { dir-=2.*min(0.,dot(dir,normal))*normal; }
            }
            let height=-dot(r,unit(s.gravity.xyz));
            let share=w/(w+x[j].w*exp(clamp(-s.shock*height,-8.,8.)));
            let dx=r-(prev[i].xyz-prev[j].xyz);
            let slip=dx-dir*dot(dx,dir);
            let frictionDelta=select(limitLength(slip,s.particleFriction*overlap),slip,length(slip)<s.staticFriction*overlap);
            contact+=share*(overlap*dir-frictionDelta);
            num+=1.;
        }
    }
    let divisor=localDivisor(num+fluidNeighbors);
    let capillary=0.00028245*pow(rest/0.55,1.75);
    let corr=w*(s.h/divisor)*(0.5*dp+s.cohesion*attraction+s.tension*capillary*curvature);
    delta[i]=vec4f(corr+contact/mix(1.,divisor,s.localRelax),num+fluidNeighbors);
}
