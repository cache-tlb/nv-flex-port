import {f,pi,tau,dt,zero,up,identity,vec,add,sub,mul,quat} from './math.js';
import {phase,self,filter,liquid} from './builder.js';

export async function potpourri(s) {
    const r=s.params.radius,lower=vec([0,f(4.2)+r*.25,0]),step=f(r*f(.9));
    let group=0;
    for(let y=0;y<10;y++) for(let z=0;z<5;z++) for(let x=0;x<5;x++) {
        const p=add(mul([2*x,2*y,2*z],f(r*f(.905))),mul([x,y,z],f(r*f(.1))));
        await s.body('box.ply',add(p,lower),2*step,step,phase(group++),{jitter:.001});
    }
    s.plinth();
    const base=s.cloth([0,0,-1],60,40,r*.5,phase(group++),1,.5,.7);
    const pins=[base,base+59,base+2340,base+2399];
    for(const j of pins) s.x[4*j+3]=0;
    const cos=f(Math.cos(f(25*f(pi/180)))),sin=f(Math.sin(f(15*f(pi/180))));
    for(let i=base;i<s.count;i++) {
        const [x,,z]=s.pos(i);
        s.setPos(i,[cos*x,4-f(sin*x),z]);
        if(!pins.includes(i)) for(const j of pins) s.spring(j,i,-.5,.05);
    }
    const anchor=s.pos(base);
    for(const j of pins.slice(1)) s.setPos(j,add(anchor,mul(sub(s.pos(j),anchor),f(.9))));
    const color=[.875,.782,.051,1].map(v=>f(v)*1.25);
    for(let i=0;i<50;i++) {
        const p=add(vec([.4,8.5+i*.25,.25]),mul(s.random.direction(),r*.25));
        await s.body('banana.obj',p,1,r,phase(group++),{stiffness:.5,jitter:r*f(.1),color});
    }
    s.set({numIterations:4,staticFriction:.7,dynamicFriction:.75,dissipation:.01,particleCollisionMargin:r*f(.05),
        sleepThreshold:r*.25,damping:.25,maxAcceleration:400});
    s.windStrength=0;s.drawPoints=0;s.gun(r*2/dt);
}

export function environment(s,width,depth,cols,rows) {
    s.featureMode=1; // eNvFlexFeatureModeSimpleSolids
    const r=f(.05),rng=s.random;
    for(let i=0;i<5;i++) {
        const z=rng.range(0,2),angle=rng.range(0,tau);
        s.collision.convex(rng,10,[i*2,0,z],.5,1,quat(up,angle));
    }
    for(let x=0;x<cols;x++) for(let z=0;z<rows;z++)
        s.cloth([x*width*r,1+z*.5,z*width*r],width,depth,r,phase(0,self|filter),.9,.8,.5,1,vec(rng.range(-.2,.2)));
    s.set({radius:r*f(1.05),dynamicFriction:.25,numIterations:8,drag:.1,lift:.5,collisionDistance:r,
        relaxationMode:0,relaxationFactor:.25});
    s.windStrength=0;s.drawPoints=0;
}

export function flag(s) {
    s.cloth([0,0,-3],64,32,.05,phase(0,self),.9,1,.9);
    const last=64*31;
    s.x[3]=s.x[4*last+3]=0;
    for(let i=0;i<s.count;i++) {
        const [x,y,z]=s.pos(i);
        s.setPos(i,[x,-z,y]);
        const v=mul(s.random.direction(),f(.1));
        for(let k=0;k<3;k++) s.vel[3*i+k]=v[k];
        if(i && i!==last) for(const j of [0,last]) s.spring(j,i,-.8,.1);
    }
    s.set({radius:.05,dynamicFriction:.25,numIterations:4,drag:.06});
    Object.assign(s,{drawPoints:0,windFrequency:.2,windStrength:10});
}

export async function clothLayers(s) {
    for(const height of [2.9,2.6,2.3,2]) s.cloth([-.6,height,-.6],64,64,.05,phase(0,self),1,.8,.5);
    const sphere=(await s.mesh('sphere.ply')).normalize();
    s.collision.place(s.collision.triangle(sphere),zero,identity,2);
    s.set({radius:.05,dynamicFriction:.1625,numIterations:8,drag:.05,collisionDistance:.05,
        shapeCollisionMargin:f(.05)*f(.1),relaxationFactor:1.3});
    s.numSubsteps=3;s.windStrength=0;
}

export function sphereCloth(s) {
    const spacing=f(f(.05)*f(.8));
    s.cloth([-35*spacing,1.5,-35*spacing],70,70,spacing,phase(0,self|filter),1,.5,.5);
    s.set({radius:.05,dynamicFriction:.45,particleFriction:.45,numIterations:8,drag:.05,
        collisionDistance:.025,relaxationMode:0,relaxationFactor:.25});
    Object.assign(s,{windStrength:0,drawPoints:0,lightDistance:3});
    s.firstUpdate=()=>s.collision.sphere(.5,[0,.5,0]);
}

export async function pasta(s) {
    const r=f(.1);
    for(let i=0;i<20;i++) {
        const a=f(f(tau*i)/20);
        s.rope(mul([f(Math.cos(a)),2,f(Math.sin(a))],.5),up,.25,Math.trunc(f(15/r)),15,phase(0,self));
    }
    const bowl=(await s.mesh('bowl.obj')).normalize(2).normals().transform(1,[-1,0,-1]);
    s.collision.place(s.collision.triangle(bowl));
    s.set({numIterations:6,radius:r,dynamicFriction:.4,dissipation:.001,sleepThreshold:r*f(.2),
        relaxationFactor:1.3,shapeCollisionMargin:.01});
    Object.assign(s,{numSubsteps:3,lightDistance:1,drawPoints:0});
}

export async function level(s) {
    const level=(await s.mesh('testzone.bin')).normalize(100).transform(1,[0,-5,0]).normals();
    const center=mul(add(...level.bounds()),.5);
    s.collision.place(s.collision.triangle(level));
    const r=f(s.id===31 || s.id===34 ? .05 : .1),distance=s.id===34?r:r*.5;
    s.set({radius:r,collisionDistance:distance,shapeCollisionMargin:distance*f(.05)});
    if(s.id===31) {
        const origin=sub(center,[-16,0,15]);
        for(let z=0;z<80;z++) for(let x=0;x<80;x++) {
            const dz=s.random.range(0,r),dx=s.random.range(0,r);
            const h=2+Math.trunc(s.random.range(0,4));
            const p=add(add(origin,mul(vec([f(x*r)*2-1,1+r,1+f(z*2*r)]),2)),[dx,0,dz]);
            s.grid(p,[2,h,2],r*f(.9),phase(z*80+x),{rigid:1,jitter:0});
        }
        s.numSolidParticles=s.count;
        s.set({dynamicFriction:.3,fluidRestDistance:r*.5,viscosity:.05,numIterations:2,
            sleepThreshold:r*f(.3),maxSpeed:2*r/dt});
        s.gun(r/dt);s.drawMesh=0;
    } else if(s.id===32) {
        s.grid(sub(center,[2,7,2]),[32,64,32],r*f(1.02),phase(0,self),{jitter:0});
        s.set({dynamicFriction:.1,numIterations:4,particleCollisionMargin:r*f(.1)});
    } else if(s.id===33) {
        const rest=f(r*f(.6));
        s.grid(sub(center,[0,7,2]),[32,64,32],rest,liquid,{jitter:0});
        s.set({dynamicFriction:.1,fluidRestDistance:rest,viscosity:.5,smoothing:.5});
        Object.assign(s,{drawPoints:0,drawEllipsoids:1,drawDiffuse:1,lightDistance:5});
    } else {
        const origin=sub(center,vec([9,1,.1]));
        for(let x=0;x<8;x++) for(let z=0;z<3;z++)
            s.cloth(add(origin,[32*x*r,0,z]),32,32,r*f(.95),phase(0,self|filter),1,.8,.8);
        s.set({dynamicFriction:.4,staticFriction:.5,numIterations:8,drag:.06,sleepThreshold:r*.125,relaxationFactor:2});
        s.windStrength=0;s.drawPoints=0;
    }
    s.post=(lo,hi)=>{s.lower=lo;s.upper=hi;};
}
