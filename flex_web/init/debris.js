import {f,F,I,at,zero,add,mul} from './math.js';
import {lattice,distanceField,gradient} from './volume.js';

function rigidAsset(mesh,spacing,expand) {
    let mean=zero;
    for(let i=0;i<mesh.p.length/3;i++) mean=add(mean,at(mesh.p,i));
    mean=mul(mean,f(3/mesh.p.length));
    const {lower,n,voxels}=lattice(mesh.copy().transform(1,mul(mean,-1)),spacing);
    const sdf=distanceField(voxels,n),particles=[];
    let center=zero;
    for(let x=0;x<n;x++) for(let y=0;y<n;y++) for(let z=0;z<n;z++) {
        const index=z*n*n+y*n+x;
        if(!voxels[index]) continue;
        const point=add(lower,mul([x+.5,y+.5,z+.5],spacing));
        const p=add(point,mul(gradient(sdf,n,index),expand));
        center=add(center,p);
        particles.push(...add(p,mean),1);
    }
    return {particles:F(particles),center:F(add(mean,mul(center,f(4/particles.length))))};
}

export async function debris(s) {
    const sources=[['rocka.ply',.2],['box.ply',.1],['torus.obj',.3],['rockd.ply',.2],['banana.obj',.3]];
    const r=f(.1);
    for(const [i,j] of [0,1,2,3,4,0,1,3].entries()) {
        const [file,scale]=sources[j],mesh=(await s.mesh(file)).normalize(scale);
        const {particles,center}=rigidAsset(mesh,r*.5,-r*.25);
        const d=s.extraData,key='debris'+i;
        d[key+'P']=mesh.p;d[key+'N']=mesh.n;d[key+'I']=I(mesh.i);
        d[key+'X']=particles;d[key+'C']=center;
    }
    const level=(await s.mesh('testzone.bin')).transform(1,[-10,0,10]);
    s.collision.place(s.collision.triangle(level));
    s.set({radius:r,dynamicFriction:.6,staticFriction:.35,particleFriction:.25,numIterations:4,
        numPlanes:0,collisionDistance:r*.5,particleCollisionMargin:r*.25});
    Object.assign(s,{numExtraParticles:32000,drawPoints:0,lightDistance:6});
    s.post=()=>{s.lower=[-5,0,0];s.upper=[5,10,5];};
}
