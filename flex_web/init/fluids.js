import {f,dt,tau,zero,up,identity,vec,add,sub,quat} from './math.js';
import {phase,self,fluid,liquid} from './builder.js';

async function viscosity(s,level,dissipation=0) {
    s.featureMode=2; // eNvFlexFeatureModeSimpleFluids
    const rest=f(.05);
    s.set({radius:.1,fluidRestDistance:rest,smoothing:.35,collisionDistance:.00125,
        shapeCollisionMargin:.00125*.25,dissipation,gravityY:-19.6,dynamicFriction:1,
        viscosity:20+20*level,adhesion:f(.1)*level,cohesion:f(.05)*level});
    s.fluidColor=[1,1,1,0];
    s.meshColor=vec([.7,.8,.9]).map(v=>f(v*f(.7)));
    s.collision.place(await s.field('bunny.ply'),[-1,0,-1],identity,2);
    s.emitter([-.2,2.75,0],[0,-1,0],[1,0,0],2*rest/dt,Math.trunc(f(1/rest)));
    s.upper[2]=5;
    Object.assign(s,{numExtraParticles:64*1024,lightDistance:5,drawEllipsoids:1,emit:1});
}

function fluidGun(s) {
    const rest=f(f(.1)*f(.55));
    s.set({radius:.1,fluidRestDistance:rest,smoothing:.5,collisionDistance:.01});
    s.numExtraParticles=64*1024;
    s.gun(rest*2/dt);
    s.drawEllipsoids=1;
    return rest;
}

export function rocks(s) {
    for(let i=0;i<5;i++) {
        const z=s.random.range(0,2),angle=s.random.range(0,10*tau);
        s.collision.convex(s.random,10,[2*i,0,z],.5,1,quat(up,angle));
    }
}

async function goo(s) {
    fluidGun(s);
    s.fluidColor=[0,.8,.2,1];
    s.set({viscosity:50,adhesion:.5});
    const c=s.collision;
    if(s.id===39) {
        s.set({dynamicFriction:.5,cohesion:.08,numPlanes:3});
        c.box([1,1.5,.1],[0,1.5,0]);
        c.box([1,.1,6],[-1,3,0]);
    } else {
        s.set({shapeCollisionMargin:.0025,dynamicFriction:1,cohesion:.3});
        rocks(s);
        c.place(await s.field('armadillo.ply'),[2,0,-1],identity,2);
    }
}

async function buoyancy(s) {
    const rest=f(.05),spacing=f(f(64*rest*f(.9))/6),sampling=f(rest*f(.8)),size=f(sampling*12);
    for(let i=0;i<3;i++) {
        await s.body('sphere.ply',[f(spacing-size*.5)+i*spacing*2,2,.6],size,sampling,phase(i),
            {invMass:[1,.25,.005][i],jitter:.0001});
    }
    s.numSolidParticles=s.count;
    s.grid(zero,[64,20,32],rest*f(.9),phase(3,self|fluid));
    s.set({radius:.1,dynamicFriction:.1,viscosity:2,numIterations:4,vorticityConfinement:180,
        fluidRestDistance:rest,numPlanes:5,cohesion:.001625,collisionDistance:rest,solidPressure:.1,
        diffuseBallistic:35,diffuseThreshold:10});
    Object.assign(s,{maxDiffuseParticles:64*1024,diffuseScale:.25,diffuseColor:[1.5,1.5,1.5,1.5],
        diffuseMotionScale:1.5,drawPlaneBias:rest*1.5,lightDistance:1.3,fluidColor:[.2,.6,.9,1],
        drawDensity:1,drawDiffuse:1,drawEllipsoids:1,drawPoints:0,warmup:1});
}

async function melting(s) {
    s.set({radius:.1,numIterations:2,dynamicFriction:.25,cohesion:0,fluidRestDistance:f(.1)*f(.6),smoothing:.5});
    const size=f(1.2);
    for(let j=0;j<3;j++) await s.body('bunny.ply',[-2+j*size,3+j*size,0],size,.05,liquid,{skin:false,jitter:0});
    s.collision.box(2,[0,1,0]);
    s.drawMesh=0;
}

function surfaceTension(s,tension) {
    s.grid([0,.2,-1],[16,64,16],fluidGun(s),liquid);
    s.set({dynamicFriction:.25,viscosity:.5,cohesion:.1,surfaceTension:tension,gravityY:0});
    s.lightDistance=4;
}

function damBreak(s,radius) {
    radius=f(radius);
    const rest=f(radius*f(.65));
    s.grid([0,rest,0],[1,2,1].map(size=>Math.ceil(f(size/rest))),rest,liquid,{jitter:rest*f(.01)});
    s.lower=[0,0,-.5];s.upper=[3,0,-.5];
    s.set({radius,fluidRestDistance:rest,restitution:.001,smoothing:.4,viscosity:.001,cohesion:.1,
        vorticityConfinement:80,numPlanes:5,maxSpeed:.5*radius*s.numSubsteps/dt});
    Object.assign(s,{fluidColor:[.113,.425,.55,1],waveFrequency:1,waveAmplitude:2,drawDiffuse:1});
}

function rockPool(s) {
    s.featureMode=2;
    const rest=f(f(.1)*f(.6));
    for(let i=0;i<4;i++) for(let j=0;j<2;j++)
        s.collision.convex(s.random,10,[f(f(.1)*24+i),0,j],.1,.5,quat(up,s.random.range(0,tau)));
    s.grid([0,.05,-1],vec(32),f(.1)*f(.55),liquid);
    s.set({radius:.1,viscosity:.01,numIterations:2,vorticityConfinement:75,fluidRestDistance:rest,
        smoothing:.5,diffuseThreshold:25,cohesion:.05,diffuseDrag:1,numPlanes:5});
    Object.assign(s,{maxDiffuseParticles:64*1024,waveAmplitude:2,drawPoints:0,drawEllipsoids:1,
        drawDiffuse:1,lightDistance:1.8,numExtraParticles:80*1024});
    s.emitter([3.8,1,1],[-1,0,0],[0,0,1],2*rest/dt);
    s.emitter([2,1,0],[1,0,0],[0,0,-1],2*rest/dt);
}

function rayleighTaylor(s) {
    const rest=f(.025),sep=f(rest*f(.7)),jitter=rest*f(.01);
    s.grid(zero,[128,4,1],sep,phase(),{invMass:0,jitter:0});
    s.grid([0,4*sep,0],[128,24,1],sep,phase(1,self|fluid),{jitter});
    s.grid([0,f(sep*24)+4*sep,0],[128,24,1],sep,phase(2,self|fluid),{jitter,invMass:.25});
    s.set({gravityY:-9,radius:.05,numIterations:10,fluidRestDistance:rest,numPlanes:5,
        cohesion:.0025,collisionDistance:.001});
    Object.assign(s,{numSubsteps:10,fluidColor:[.2,.6,.9,1],lightDistance:1.7,pointScale:.9,blur:2,warmup:1});
}

function trigger(s) {
    s.grid([1.75,2,-.25],[10,5,10],.05,phase(0,self),{jitter:0});
    s.numExtraParticles=10000;
    s.collision.box(.5,[0,.5,0]);
    s.collision.box(.5,[2,.5,0],identity,0x7f000010);
    s.set({radius:.05,dynamicFriction:.025,numIterations:4,particleCollisionMargin:f(.05)**2});
    s.numSubsteps=1;
    s.gun(1);
}

function forceField(s) {
    s.grid([-1,.01,0],[200,6,50],.005,phase(0,self));
    s.set({radius:.01,dynamicFriction:.4,staticFriction:.4,particleFriction:.25,numIterations:2});
    s.post=()=>{s.lower=sub(s.lower,vec(1));s.upper=add(s.upper,vec(1));};
}

function initialOverlap(s) {
    s.set({radius:.1,numIterations:2,maxAcceleration:50});
    s.collision.box(1);
    s.particle([0,.5,0],1,0);
}

export const fluids=[
    s=>viscosity(s,.5),s=>viscosity(s,3),s=>viscosity(s,5,.12),goo,goo,buoyancy,melting,
    s=>surfaceTension(s,0),s=>surfaceTension(s,10),s=>surfaceTension(s,20),
    s=>damBreak(s,.05),s=>damBreak(s,.1),s=>damBreak(s,.15),rockPool,rayleighTaylor,trigger,forceField,initialOverlap
];
