import {f,pi,tau,dt,up,vec,add,sub,mul,unit,len,bounds,quat} from './math.js';
import {phase,self,fluid,liquid} from './builder.js';
import {rocks} from './fluids.js';

const corners=start=>[start,start+31,start+992,start+1023];

export async function parachutes(s) {
    const r=f(.055),size=f(r*f(8.5));
    let group=0;
    for(let i=0;i<2;i++) {
        const first=s.cloth([i*32*r,10+i*1.5,0],32,32,r,phase(group++,self),1,.8,.8,1.1);
        const [a,b,c,d]=corners(first);
        for(const [j,k] of [[a,b],[b,d],[d,c],[a,c]]) s.spring(j,k,1,-.1);
    }
    for(let i=0;i<2;i++) {
        const p=[f(i*32*r+16*r)-.5*size,9.5+i*1.5,16*r-.5];
        await s.body('bunny.ply',p,size,r,phase(group++),{invMass:.15,jitter:0,velocity:s.random.direction()});
        const attach=s.count-1;
        s.x[4*attach+3]=2;
        const ids=corners(i*1024);
        const start=mul(ids.map(j=>s.pos(j)).reduce(add),.25);
        start[1]=p[1];
        for(const j of ids) {
            const dir=sub(s.pos(j),start),length=len(dir),base=s.count;
            const n=Math.trunc(f(f(length/r)*f(1.1)));
            s.rope(start,unit(dir),1.2,n,length,phase(group++),.5,0,[attach]).push(j);
            s.spring(attach,base,1.2,-.5);
            s.spring(j,s.count-1,1);
        }
    }
    const [lo,hi]=bounds(s.x,4),center=mul(add(lo,hi),.5),w=sub(hi,lo)[0]*.5;
    center[1]=0;
    for(let i=0;i<3;i++) await s.body('box.ply',add(center,[i-1,5,0]),r*9,r*f(.9),phase(group++),
        {invMass:.5,jitter:0,expand:-r*1.5});
    for(let j=0;j<2;j++) for(let i=0;i<8;i++) {
        const p=add(add(vec([lo[0]+.5,0,lo[2]-.5]),[Math.floor(i/3),6+j,i%3]),mul(s.random.direction(),.5));
        await s.body('box.ply',p,r*4,r*f(.9),phase(group++),{jitter:0,expand:-2*r});
    }
    s.numSolidParticles=s.count;
    for(const sign of [-1,1]) s.collision.box([.125,.5,w+.25],add(center,[sign*f(w+.125),.25,0]));
    for(const sign of [-1,1]) s.collision.box([w+.25,.5,.125],add(center,[0,.25,sign*f(w+.125)]));
    const n=Math.trunc(f(2*w/r));
    s.grid(sub(center,[w,0,w]),[n,Math.trunc(f(.625/r)),n],r,phase(group++,self|fluid),{invMass:2});
    s.set({radius:.1,fluidRestDistance:r,numIterations:4,viscosity:1,dynamicFriction:.05,collisionDistance:r*.5,
        vorticityConfinement:120,cohesion:.0025,drag:.06,solidPressure:0,diffuseThreshold:1,diffuseBallistic:35});
    Object.assign(s,{maxDiffuseParticles:64*1024,diffuseScale:.25,diffuseColor:[2.5,2.5,2.5,2.5],
        diffuseMotionScale:1.5,windStrength:0,windFrequency:0,drawEllipsoids:1,drawPoints:0,drawDiffuse:1,ropeScale:.2});
}

async function rigidFluid(s) {
    const r=f(.1),rest=f(r*f(.55)),rng=s.random;
    rng.next();
    rocks(s);
    for(let z=0;z<10;z++) for(let x=0;x<50;x++) {
        const size=mul([2,f(2+rng.range(0,4)),2],r*.5);
        const dz=rng.range(0,r),dx=rng.range(0,r);
        const p=add(vec([f(x*r)*2-1,1+r,1+f(z*2*r)]),[dx*.5,0,dz*.5]);
        await s.body('box.ply',p,size,r*.5,phase(z*50+x),{jitter:0});
    }
    s.numSolidParticles=s.count;s.numExtraParticles=64*1024;
    s.set({radius:r,dynamicFriction:.5,viscosity:.1,fluidRestDistance:rest,solidRestDistance:r*.5});
    s.gun(2*rest/dt);
    s.drawPoints=0;s.drawEllipsoids=1;
}

async function block(s) {
    const r=f(.1),rest=f(r*f(.55)),rng=s.random,c=s.collision;
    c.convex(rng,6,[5,-.1,.6],1,1);
    c.convex(rng,10,[2.5,.25,1],.25,.35,quat(up,rng.range(0,tau)));
    for(const [p,axis,offset] of [
        [[3.8,0,1],[1,0,0],0],[[3.8,0,2.6],[1,0,0],.2],
        [[4.6,.5,.2],[1,0,1],0],[[4.6,.5,2],[1,0,1],.2]
    ]) c.convex(rng,12,p,.5,.7,quat(axis,f(f(offset)+rng.range(0,tau))));
    for(let i=0;i<32;i++) await s.body('torus.obj',[4.5,2+f(2*r*i),1],.3,r*.5,phase(i),{invMass:.125,jitter:0});
    s.numSolidParticles=s.count;
    s.grid([0,rest*.5,0],[1.76,2.2,3.5].map(v=>Math.trunc(f(f(v)/rest))),rest,phase(32,self|fluid));
    s.set({radius:r,vorticityConfinement:40,fluidRestDistance:rest,numPlanes:5});
    Object.assign(s,{maxDiffuseParticles:128*1024,diffuseScale:.75,waveFloorTilt:-.025,
        lightDistance:1,drawDensity:1,drawDiffuse:1,drawEllipsoids:1,drawPoints:0,warmup:1});
}

function clothFluid(s,goo) {
    const r=f(.1),angle=f(25*f(pi/180));
    for(const [group,origin] of [[0,[0,1,0]],[1,[.75,1,0]],[2,[1.5,.5,0]]]) {
        const base=s.cloth(origin,32,32,r*.25,phase(group),1,.4,.4,.25);
        const pins=corners(base);
        for(const j of pins) s.x[4*j+3]=0;
        // The native loop measures tethers before it tilts later corners.
        for(let i=base;i<s.count;i++) {
            if(!group) {
                const [x,,z]=s.pos(i);
                s.setPos(i,[f(Math.cos(angle))*x,1.5-f(f(Math.sin(angle))*x),z]);
            }
            if(!pins.includes(i)) for(const j of pins) s.spring(j,i,-.5,group ? .1 : .05);
        }
        const anchor=s.pos(base);
        for(const j of pins.slice(1)) s.setPos(j,add(anchor,mul(sub(s.pos(j),anchor),f(group ? .8 : .9))));
    }
    Object.assign(s,{numSolidParticles:s.count,numExtraParticles:64*1024,numSubsteps:3,maxDiffuseParticles:32*1024,
        lightDistance:3,drawPoints:0,drawEllipsoids:1});
    s.set({radius:r,numIterations:5,fluidRestDistance:r*.5,smoothing:.5,solidPressure:.25,maxSpeed:f(1.5*r)/dt,
        dynamicFriction:goo ? .3 : .125,cohesion:goo ? .025 : .0035,viscosity:goo?50.85:4});
    if(goo) s.fluidColor=[0,.8,.2,1];
    s.emitter([-.25,1.75,.5],[1,0,0],[0,-1,0],r*.5/(2*dt));
}

async function bath(s) {
    const r=f(.1),rest=f(r*f(.55));
    let group=1;
    for(const [type,x,z] of [['bunny',4,0],['box',4,1],['bunny',3,0],['sphere',3,1],['bunny',2,1],['box',2,0]])
        await s.body(type+'.ply',[x,0,z],type==='bunny' ? .5 : .45,r*.5,phase(group++),{invMass:.25,jitter:0});
    s.numSolidParticles=s.count;
    s.grid([0,0,.6],[24,48,24],rest,liquid);
    s.lower=vec(0);
    s.set({radius:r,dynamicFriction:.01,viscosity:2,numIterations:4,vorticityConfinement:40,fluidRestDistance:rest,
        solidPressure:0,relaxationFactor:0,cohesion:.02,collisionDistance:.01,numPlanes:5});
    s.emitter([r,1,.65],[1,0,0],[0,0,-1],rest*2/dt);
    Object.assign(s,{maxDiffuseParticles:64*1024,fluidColor:[.113,.425,.55,1],numExtraParticles:48*1024,
        lightDistance:1.8,waveAmplitude:2,warmup:1,drawPoints:0,drawEllipsoids:1,drawDiffuse:1});
}

export const coupled=[rigidFluid,block,s=>clothFluid(s,false),s=>clothFluid(s,true),bath];
