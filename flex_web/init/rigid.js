import {f,dt,vec,mul,add} from './math.js';
import {phase,self} from './builder.js';

async function pile(s,height) {
    const r=s.params.radius,step=f(r*f(.9)),size=mul([2,height,2],step),lower=vec([0,1.5+r*.25,0]);
    for(let y=0;y<10;y++) for(let z=0;z<10;z++) for(let x=0;x<10;x++) {
        const p=add(mul([2*x,y*height,2*z],f(r*f(.905))),mul([x,y,z],f(r*f(.1))));
        // rigidOffsets acquires its leading zero with the first body.
        const group=s.clusters.length?s.clusters.length+2:1;
        await s.body('box.ply',add(p,lower),size,step,phase(group),{jitter:.002});
    }
    s.plinth();
    s.set({numIterations:8,dynamicFriction:.4,dissipation:.01,particleCollisionMargin:r*f(.05),
        sleepThreshold:r*.25,shockPropagation:3});
    s.windStrength=0;s.drawPoints=0;s.gun(r*2/dt);
}

async function bananas(s) {
    const r=s.params.radius,lower=vec([0,1+r*.25,0]);
    const color=[.875,.782,.051,1].map(v=>f(v)*1.25);
    let group=0;
    for(let x=0;x<3;x++) for(let y=0;y<40;y++) for(let z=0;z<2;z++) {
        const p=add(lower,mul([x,f(y*f(.4)),z],f(1.1)));
        await s.body('banana.obj',p,1,r*f(.95),phase(group++),{stiffness:.8,jitter:r*f(.1),color});
    }
    s.plinth();
    s.set({numIterations:2,dynamicFriction:.25,dissipation:.03,particleCollisionMargin:r*f(.05),
        sleepThreshold:r*f(.2),shockPropagation:2.5,restitution:.55,damping:.25});
    s.numSubsteps=3;s.drawPoints=0;s.gun(2*r/dt);
}

async function lowDimensional(s) {
    const r=f(.1);
    await s.body('box.ply',[0,1,0],[1.2,.001,1.2],r,phase(),{jitter:0});
    for(let i=0;i<64;i++)
        await s.body('box.ply',[(i>>3)*r,0,(i%8)*r],[.1,.8,.1],r,phase(1+i),{jitter:0});
    s.set({radius:r,dynamicFriction:1,fluidRestDistance:r,numIterations:4,collisionDistance:r*.5,shockPropagation:5});
    Object.assign(s,{diffuseScale:.75,lightDistance:3,fluidColor:[.2,.6,.9,1],drawMesh:0});
}

async function sand(s) {
    const r=f(.075);
    await s.body('sphere.ply',[8,4,2],1,r,phase(1),{invMass:0,jitter:0});
    s.numSolidParticles=s.count;
    await s.body('sandcastle.obj',[-2,-r*f(.15),0],4,r*f(1.0001),phase(0,self),{skin:false,rigid:false,jitter:0});
    s.set({radius:r,staticFriction:1,dynamicFriction:.5,numIterations:12,particleCollisionMargin:r*.25,
        sleepThreshold:r*.25,shockPropagation:6,restitution:.2,damping:.14});
    s.colors[0]=[.805,.702,.401,1];
}

export const rigid=[s=>pile(s,2),s=>pile(s,4),s=>pile(s,12),bananas,lowDimensional,sand];
