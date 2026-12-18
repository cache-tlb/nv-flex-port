import {f,pi,tau,dt,vec,identity,add,sub,mul,bounds,quat} from './math.js';
import {disc} from './mesh.js';
import {phase,self,filter,liquid} from './builder.js';

async function ramp(s) {
    s.set({radius:.1,dynamicFriction:.35,numIterations:8,collisionDistance:.05});
    Object.assign(s,{windStrength:0,numSubsteps:1,drawPoints:0});
    for(let i=0;i<3;i++) {
        await s.body('box.ply',[0,3.5,-2*i],.5,.1,phase(i),{jitter:0});
        s.collision.box([5,.25,1],[3,1,-2*i],quat([0,0,1],-pi/16*(i+1)));
    }
}

function moving(s) {
    const spacing=f(f(.05)*f(.8));
    for(let i=0;i<3;i++) s.cloth([-20*spacing,1.5+i*f(.2),-20*spacing],40,40,spacing,phase(0,self|filter),1,.5,.5);
    s.set({radius:.05,dynamicFriction:.45,particleFriction:.45,numIterations:8,drag:.05,
        collisionDistance:.025,relaxationMode:0,relaxationFactor:.25});
    Object.assign(s,{windStrength:0,drawPoints:0,lightDistance:3});
    s.firstUpdate=()=>{
        const c=s.collision,p=[0,.5,0];
        switch(s.id) {
            case 13:c.box([1,.5,1],p);break;
            case 14:c.sphere(.5,p);break;
            case 15:c.capsule(.1,1.5,p);break;
            case 16:c.place(c.triangle(disc(.75,32)),p);break;
        }
    };
}

async function collision(s) {
    const rng=s.random,c=s.collision,r=f(.05);
    s.set({radius:r,dynamicFriction:.25,numIterations:2,particleCollisionMargin:r*.5,shapeCollisionMargin:r*.5,maxSpeed:r/dt});
    s.grid([0,3,0],[30,50,30],r,phase(0,self),{jitter:0});
    const box=c.triangle((await s.mesh('box.ply')).normalize()),sdf=await s.field('bunny.ply');
    const size=()=>rng.range(.1,.25);
    const orientation=()=>{
        const a=rng.range(0,tau);
        return quat(rng.sphere(),a);
    };
    for(let i=0;i<4;i++) for(let j=0;j<4;j++) for(let k=0;k<4;k++) {
        const type=rng.next()%6,p=mul([i,j+.5,k],.5),q=orientation();
        switch(type) {
            case 0:c.sphere(size(),p,q);break;
            case 1:{
                const h=rng.range()*.25;
                c.capsule(size()*.5,h,p,q);break;
            }
            case 2:c.box(mul([size(),size(),size()].reverse(),.75),p,q);break;
            case 3:{
                const rotation=quat(rng.sphere(),rng.range(0,tau));
                c.convex(rng,6+rng.next()%6,p,.1,.25,rotation);break;
            }
            case 4:c.place(box,p,q,rng.range(.5,1)*.25);break;
            case 5:c.place(sdf,p,q,.5);break;
        }
    }
    s.centerCamera=cam=>{cam[1]=2;cam[2]=6;};
}

function layers(s) {
    const r=f(.05),c=s.collision;
    if(s.id===18) {
        for(let i=0;i<8;i++) {
            const mask=0x01000000<<i;
            s.grid([-.25,6+f(2*i*r),-.25],[10,1,10],r,phase(i,self,mask),{jitter:0});
            c.box([.5,.1,.5],[0,.5+i*.5,0],identity,mask);
        }
    } else {
        s.grid([.4,1+r*.5,.1],[10,5,10],r,phase(0,self),{jitter:0});
        const mesh=disc(1,4);
        mesh.p[1]-=.5;mesh.normals();
        const a=c.triangle(mesh),b=c.triangle(mesh),d=c.triangle(mesh);
        for(const [asset,x,z,y] of [[a,0,0,.5],[a,1,1,.5],[b,-1,1,.5],[b,1,-1,1],[d,-1,-1,.25]])
            c.place(asset,[x,.5,z],identity,[1,y,1]);
    }
    s.set({radius:r,dynamicFriction:.025,numIterations:4,particleCollisionMargin:r*r});
    s.numSubsteps=1;
}

async function torus(s) {
    const local=s.id===20,r=f(.05),rest=f(r*f(.6));
    s.grid([0,1,0],vec(Math.ceil(f(1/rest))),rest,liquid,{jitter:rest*f(.01)});
    const center=mul(add(...bounds(s.x,4)),.5);
    const mesh=(await s.mesh('torus.obj')).transform(f(.7)).flip();
    for(let i=0;i<s.count;i++) s.setPos(i,sub(s.pos(i),[f(2.1),0,0]));
    s.collision.place(s.collision.triangle(mesh),center);
    s.set({radius:r,fluidRestDistance:rest,dynamicFriction:local?0:.1,collisionDistance:local ? .05 : rest,
        shapeCollisionMargin:local ? .00001 : .05,maxSpeed:2*rest/dt,numIterations:local?4:3,
        smoothing:.4,viscosity:.001,cohesion:.05});
    Object.assign(s,{drawPoints:+!local,drawEllipsoids:+local,drawDiffuse:1});
}

function localCloth(s) {
    s.cloth([.5,1.45,-.5],32,20,.05,phase(0,self|filter),1,1,1);
    for(let i=0;i<s.count;i++) {
        if(i!==1 && i!==20) for(const j of [1,20]) s.spring(j,i,-.8,.01);
        if(s.x[4*i]===.5) s.x[4*i+3]=0;
    }
    s.collision.box([.5,1.1,.6],[0,1,0]);
    s.set({radius:.1,shapeCollisionMargin:.05,numIterations:6});
    s.drawPoints=0;
}

export const shapes=[ramp,moving,moving,moving,moving,collision,layers,layers,torus,localCloth,torus];
