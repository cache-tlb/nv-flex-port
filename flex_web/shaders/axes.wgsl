@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read> x: array<vec4f>;
@group(1) @binding(2) var<storage, read> phase: array<i32>;
@group(1) @binding(3) var<storage, read> counts: array<i32>;
@group(1) @binding(4) var<storage, read> neighbors: array<i32>;
@group(1) @binding(5) var<storage, read_write> q1: array<vec4f>;
@group(1) @binding(6) var<storage, read_write> q2: array<vec4f>;
@group(1) @binding(7) var<storage, read_write> q3: array<vec4f>;

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=ids[tid];
    var axes=identity;
    var sizes=vec3f(select(0.72*s.solidRest,0.5*s.fluidRest,fluid(phase[i])));
    if(fluid(phase[i]) && s.anisotropy>0.) {
        var cov=mat3x3f(); var mean=vec3f(0); var sum=0.;
        for(var k=0; k<counts[i]; k++) {
        let j=neighbors[i+k*s.capacity];
            var r=x[j].xyz-x[i].xyz;
            let w=surfaceWeight(r);
            r/=s.h;
            mean+=r*w; cov+=w*outer(r,r); sum+=w;
        }
        sum=max(sum,1e-8);
        mean/=sum;
        cov=cov*(1./sum)-outer(mean,mean);
        for(var it=0;it<4;it++) {
            let off=abs(vec3f(cov[1][2],cov[0][2],cov[0][1]));
            let k=select(select(2,1,off.y>off.z),select(2,0,off.x>off.z),off.x>off.y);
            let a=(k+1)%3; let b=(k+2)%3;
            let q=2.*cov[a][b]; let d=cov[a][a]-cov[b][b];
            if(abs(q)<1e-10) { break; }
            let t=q/(d+select(1.,-1.,d<0.)*sqrt(d*d+q*q));
            let c=inverseSqrt(1.+t*t);
            var r=identity;
            r[a][a]=c; r[b][b]=c; r[a][b]=t*c; r[b][a]=-t*c;
            cov=transpose(r)*cov*r; axes=axes*r;
        }
        let sigma=sqrt(max(vec3f(cov[0][0],cov[1][1],cov[2][2]),vec3f(0)));
        sizes=s.h*clamp(s.anisotropy*sigma,vec3f(s.axisMin),vec3f(s.axisMax));
    }
    q1[i]=vec4f(axes[0],sizes.x); q2[i]=vec4f(axes[1],sizes.y); q3[i]=vec4f(axes[2],sizes.z);
}
