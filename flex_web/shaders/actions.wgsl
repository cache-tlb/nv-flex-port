// Demo callbacks that modify particles at the beginning of a time step.
@group(1) @binding(0) var<storage,read_write> x:array<vec4f>;
@group(1) @binding(1) var<storage,read_write> vel:array<f32>;
@group(1) @binding(2) var<storage,read> args:array<vec4f>;
@group(1) @binding(3) var<storage,read> contacts:array<i32>;
@group(1) @binding(4) var<storage,read> motion:array<vec4f>;
@group(1) @binding(5) var<storage,read_write> seeds:array<u32>;

fn samplePosition()->f32 {
    let a=seeds[0]; let b=seeds[1];
    seeds[0]=b^((a<<5u)|(a>>27u))^(a*b);
    seeds[1]=seeds[0]^((b<<12u)|(b>>20u));
    return f32(seeds[0])/4294967296.-.5;
}

fn random(seed:u32)->f32 {
    var n=seed*747796405u+2891336453u;
    n=((n>>((n>>28u)+4u))^n)*277803737u;
    return f32((n>>22u)^n)/4294967296.-.5;
}

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid:vec3u) {
    let i=i32(gid.x);
    if (i>=job.x || i>=s.capacity) { return; }
    switch i32(args[0].x) {
        case 35: {
            let dir=x[i].xyz-args[1].xyz;
            let force=args[0].y;
            let falloff=select(1.,max(0.,1.-length(dir)/5.),force<0.);
            let dv=unit(dir)*force*falloff*(random(u32(i+s.frameIndex*s.capacity))+.5);
            for(var k=0;k<3;k++) {vel[3*i+k]+=dv[k];}
        }
        case 51: {
            // Preserve the order of the RNG stream for simultaneous hits.
            if(i!=0) {return;}
            for(var index=0;index<job.x;index++){
                for(var k=0;k<contacts[index];k++) {
                    if(motion[index*s.maxContacts+k].w==1.) {
                        let z=samplePosition();
                        x[index]=vec4f(samplePosition(),1,z,1);
                        for(var j=0;j<3;j++){vel[3*index+j]=0.;}
                    }
                }
            }
        }
        case 59: {
            if (i<i32(args[0].y)) {
                x[i].w=.9;
                vel[3*i]=-15.; vel[3*i+1]=0.; vel[3*i+2]=0.;
            }
        }
        default: {
            let r=x[i].xyz-args[1].xyz;
            let w=args[4].xyz;
            let offset=x[i].xyz-args[2].xyz;
            let inertial=-args[0].y*args[3].xyz-args[0].z*(cross(w,cross(w,offset))+cross(args[5].xyz,offset));
            x[i]=vec4f(rotateQ(args[6],r)+args[2].xyz,x[i].w);
            for(var k=0;k<3;k++) { vel[3*i+k]+=s.frameTime*inertial[k]; }
        }
    }
}
