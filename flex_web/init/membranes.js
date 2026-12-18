import {f,pi,tau,dt,zero,up,at,add,sub,mul,dot,cross,quat,rotateY} from './math.js';
import {phase,self,filter,fluid} from './builder.js';

// ClothMesh orders undirected edges lexicographically. The two opposing
// vertices retain triangle insertion order for the bending constraint.
function surface(s,mesh,flags,invMass,stretch,bend,pressure=false) {
    const base=s.count, start=s.triangles.length/3, count=mesh.i.length/3;
    const edges=new Map(),gradients=[];
    let volume=0;
    for(let i=0;i<mesh.p.length/3;i++) {
        const p=at(mesh.p,i);
        s.particle(p,typeof invMass==='function'?invMass(p):invMass,flags);
        gradients.push(zero);
    }
    for(let i=0;i<mesh.i.length;i+=3) {
        const a=mesh.i[i],b=mesh.i[i+1],c=mesh.i[i+2];
        s.triangles.push(base+a,base+b,base+c);
        for(let j=0;j<3;j++) {
            const x=mesh.i[i+j],y=mesh.i[i+(j+1)%3],z=mesh.i[i+(j+2)%3];
            const u=Math.min(x,y),v=Math.max(x,y),key=u*gradients.length+v;
            if(!edges.has(key)) edges.set(key,[u,v]);
            edges.get(key).push(z);
        }
        if(pressure) {
            const p=s.pos(base+a),n=cross(sub(s.pos(base+b),p),sub(s.pos(base+c),p));
            volume=f(volume+dot(p,n));
            for(const j of [a,b,c]) gradients[j]=add(gradients[j],n);
        }
    }
    for(const key of [...edges.keys()].sort((a,b)=>a-b)) {
        const [a,b,c,d]=edges.get(key);
        s.spring(base+a,base+b,stretch);
        if(d!==undefined) s.spring(base+c,base+d,bend);
    }
    if(pressure) {
        const sum=gradients.reduce((total,g)=>f(total+dot(g,g)),0);
        s.balloons.push({start,count,volume,scale:1/sum});
    }
}

export async function inflatables(s) {
    const rng=s.random;
    for(let i=0;i<5;i++) {
        const z=rng.range(0,2),angle=rng.range(0,tau);
        s.collision.convex(rng,10,[i*2,0,z],.75,1,quat(up,angle));
    }
    for(let y=0;y<2;y++) for(let i=0;i<4;i++) {
        const mesh=await s.mesh((i+y)&1?'sphere.ply':'box_high_weld.ply');
        mesh.normalize().transform(1,[2*i,1+2*y,1.5]);
        surface(s,mesh,phase(y*4+i),1,.8,1,true);
    }
    s.set({radius:.12,dynamicFriction:.4,numIterations:10,particleCollisionMargin:f(.12)*f(.05),
        collisionDistance:.01,relaxationMode:0,relaxationFactor:.25});
    Object.assign(s,{windStrength:0,drawPoints:0,drawCloth:0});
}

export async function tearing(s) {
    const mesh=await s.mesh('irregular_plane.obj'),cos=f(Math.cos(pi*.5));
    mesh.transform(2,zero,([x,y,z])=>rotateY([x,f(f(cos*y)-z),f(y+f(cos*z))],pi));
    const top=mesh.bounds()[1][1];
    mesh.transform(1,[0,1.5,0]);
    surface(s,mesh,phase(0,self|filter),p=>p[1]===f(top+1.5)?0:1,.8,.8);
    s.set({radius:.065,dynamicFriction:.025,numIterations:16,particleCollisionMargin:f(.065)*f(.05),
        drag:.03,relaxationMode:0,relaxationFactor:.35});
    Object.assign(s,{numExtraParticles:1000,tear:true,drawPoints:0});
}

// Same rejection sequence as PoissonSample3D. Binning only rules out
// candidates farther than one separation, without consuming random draws.
function poisson(rng,radius,sep,maxPoints,maxAttempts) {
    const points=[],bins=new Map(),width=Math.ceil(2*radius/sep)+3,step=width*width;
    const limit=f(sep*sep),offsets=[];
    for(let i=-1;i<=1;i++) for(let j=-1;j<=1;j++) for(let k=-1;k<=1;k++) offsets.push(i*step+j*width+k);
    let attempts=0;
    sample:while(points.length<maxPoints && attempts<maxAttempts) {
        const z=rng.range(-1,1),y=rng.range(-1,1),x=rng.range(-1,1);
        const v=[x,y,z];
        if(dot(v,v)>=1) continue;
        attempts++;
        const p=mul(v,radius);
        const key=Math.floor(p[0]/sep)*step+Math.floor(p[1]/sep)*width+Math.floor(p[2]/sep);
        for(const offset of offsets) {
            const list=bins.get(key+offset);
            if(!list) continue;
            for(const other of list) {
                const d=sub(p,other);
                if(dot(d,d)<limit) continue sample;
            }
        }
        if(!bins.has(key)) bins.set(key,[]);
        bins.get(key).push(p);
        points.push(p);attempts=0;
    }
    return points;
}

export async function balloons(s) {
    const r=f(.1);
    for(let i=0;i<4;i++) s.collision.convex(s.random,10,[2*i,0,0],.25,.5,quat(up,s.random.range(0,tau)));
    s.set({radius:r,dynamicFriction:.125,numIterations:5,particleCollisionMargin:r*f(.05),
        maxSpeed:f(1.5*r)/dt,collisionDistance:.01,solidPressure:0,fluidRestDistance:r*f(.65),cohesion:.02});
    const mesh=await s.mesh('sphere_high.ply'),n=mesh.p.length/3;
    for(let y=0;y<2;y++) for(let i=0;i<2;i++) {
        mesh.normalize().transform(1,[2+2*i,f(.4)+y*f(1.2),1]);
        surface(s,mesh,phase(y*2+i,self|filter),.25,1,1);
    }
    Object.assign(s,{numSubsteps:3,numSolidParticles:s.count,numExtraParticles:s.count,tear:true,
        drawPoints:0,drawEllipsoids:1,drawCloth:0,warmup:1});
    const water=poisson(s.random,f(.45),f(r*f(.42)),10000,10000);
    for(let i=0;i<4;i++) {
        let center=zero;
        for(let j=0;j<n;j++) center=add(center,s.pos(i*n+j));
        center=mul(center,f(1/n));
        for(const p of water) s.particle(add(center,p),1,phase(4+i,self|fluid));
    }
}
