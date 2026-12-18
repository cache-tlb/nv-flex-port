import {f,F,I,asInt,zero,vec,add,sub,mul,times,min,max,at,bounds,len,unit,Random,pi,dt} from './math.js';
import {loadMesh,loadField} from './mesh.js';
import {lattice,gradient,distanceField} from './volume.js';
import {Colliders,channels} from './collision.js';
import {packConstraints,packSkins,skinVertices} from './constraints.js';

export const self=0x100000,filter=0x200000,fluid=0x400000;
export const phase=(group=0,flags=0,mask=channels)=>(mask&channels)|(flags&0xf00000)|(group&0xfffff);
export const liquid=phase(0,fluid|self);
const palette=[[0,.5,1],[.797,.354,0],[.092,.465,.82],[0,.349,.173],
    [.875,.782,.051],[0,.17,.453],[.673,.111,0],[.612,.194,.394]];
export const rigidPalette=[palette[0],palette[1],palette[3],palette[4],[.01,.17,.453],palette[6],palette[7]];
const layout=['numIterations','gravityX','gravityY','gravityZ','radius','solidRestDistance',
    'fluidRestDistance','dynamicFriction','staticFriction','particleFriction','restitution','adhesion',
    'sleepThreshold','maxSpeed','maxAcceleration','shockPropagation','dissipation','damping',
    'windX','windY','windZ','drag','lift','cohesion','surfaceTension','viscosity','vorticityConfinement',
    'anisotropyScale','anisotropyMin','anisotropyMax','smoothing','solidPressure','freeSurfaceDrag',
    'buoyancy','diffuseThreshold','diffuseBuoyancy','diffuseDrag','diffuseBallistic','diffuseLifetime',
    'collisionDistance','particleCollisionMargin','shapeCollisionMargin'];

export class Builder {
    constructor(id) {
        this.id=id;
        this.random=new Random();
        this.files=new Map();
        this.templates=new Map();
        this.collision=new Colliders();
        this.extraData={};
        this.x=[];this.vel=[];this.phase=[];
        this.springs=[];this.triangles=[];this.ropes=[];this.balloons=[];
        this.rigidNormals=[];this.clusters=[];this.skins=[];this.softSkins=[];
        this.emitters=[[...zero,...zero,...zero,1,8,0,0]];
        this.colors=palette.map(rgb=>[...rgb,1]);
        this.lower=vec(Infinity);this.upper=vec(-Infinity);
        this.fluidColor=[.1,.4,.8,1];this.diffuseColor=[1,1,1,1];this.meshColor=vec(.9);
        this.numSubsteps=2;this.numSolidParticles=0;this.numExtraParticles=0;
        this.maxDiffuseParticles=0;this.maxNeighborsPerParticle=96;this.maxContactsPerParticle=6;
        this.featureMode=0;
        this.drawDensity=0;
        this.drawPoints=this.drawMesh=this.drawCloth=this.drawRopes=1;
        this.drawEllipsoids=this.drawDiffuse=this.drawOpaque=this.emit=this.warmup=0;
        this.pointScale=this.ropeScale=this.blur=this.ior=this.diffuseMotionScale=1;
        this.drawPlaneBias=this.waveFloorTilt=0;this.diffuseScale=.5;
        this.lightDistance=2;this.fogDistance=.005;this.windStrength=1;this.windFrequency=.1;
        this.waveFrequency=this.waveAmplitude=1.5;
        this.camSpeed=.075;this.camNear=.01;this.camFar=1000;
        this.params=Object.fromEntries(layout.map(key=>[key,0]));
        this.set({gravityY:-9.8,radius:.15,numIterations:3,anisotropyScale:1,anisotropyMin:.1,
            anisotropyMax:2,smoothing:1,maxSpeed:3.4028234663852886e38,maxAcceleration:100,
            numPlanes:1,relaxationMode:1,relaxationFactor:1,solidPressure:1,cohesion:.025,buoyancy:1,
            diffuseThreshold:100,diffuseBuoyancy:1,diffuseDrag:.8,diffuseBallistic:16,diffuseLifetime:2});
    }
    set(values) {
        for(const [key,value] of Object.entries(values)) {
            if(!layout.includes(key) && !['numPlanes','relaxationMode','relaxationFactor'].includes(key))
                throw Error('Invalid Flex parameter '+key);
            this.params[key]=f(value);
        }
    }
    get count() {return this.phase.length;}
    pos(i) {return at(this.x,i,4);}
    setPos(i,p) {for(let j=0;j<3;j++) this.x[4*i+j]=f(p[j]);}
    particle(p,w,flags,v=zero) {
        this.x.push(f(p[0]),f(p[1]),f(p[2]),f(w));
        this.vel.push(f(v[0]),f(v[1]),f(v[2]));
        this.phase.push(flags);
        return this.count-1;
    }
    spring(a,b,stiffness,give=0,length=len(sub(this.pos(a),this.pos(b)))) {
        this.springs.push(a,b,f(f(1+f(give))*length),f(stiffness));
    }
    cluster(ids,stiffness,center=null,threshold=0,creep=0) {
        this.clusters.push({ids,stiffness,center,threshold,creep});
    }
    rigid(first,k) {
        this.cluster(Array.from({length:this.count-first},(_,i)=>first+i),k);
    }
    grid(lower,dims,spacing,flags,{invMass=1,velocity=zero,jitter=.005,rigid=null,sphere=false}={}) {
        const first=this.count, [dx,dy,dz]=dims, origin=vec(lower);
        const mid=sphere?(dx-1)*.5:0;
        for(let x=0;x<dx;x++) for(let y=0;y<dy;y++) for(let z=0;z<dz;z++) {
            const offset=[x-mid,y-mid,z-mid];
            if(sphere && offset[0]**2+offset[1]**2+offset[2]**2>mid*mid) continue;
            const p=add(origin,mul(offset,f(spacing)));
            this.particle(add(p,mul(this.random.direction(),f(jitter))),invMass,flags,velocity);
        }
        if(rigid!=null) this.rigid(first,rigid);
        return first;
    }
    cloth(lower,width,height,spacing,flags,stretch,bend,shear,invMass=1,velocity=zero) {
        const base=this.count;
        for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
            const i=this.particle(add(vec(lower),mul([x,0,y],f(spacing))),invMass,flags,velocity);
            if(x && y) this.triangles.push(i-width-1,i-width,i,i-width-1,i,i-1);
        }
        for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
            const i=base+y*width+x;
            if(x) this.spring(i,i-1,stretch);
            if(x>1) this.spring(i,i-2,bend);
            if(y && x+1<width) this.spring(i,i-width+1,shear);
            if(y && x) this.spring(i,i-width-1,shear);
        }
        for(let x=0;x<width;x++) for(let y=0;y<height;y++) {
            const i=base+y*width+x;
            if(y) this.spring(i,i-width,stretch);
            if(y>1) this.spring(i,i-2*width,bend);
        }
        return base;
    }
    rope(start,dir,k,n,length,flags,invMass=1,give=.075,indices=[]) {
        let p=start;
        const step=mul(dir,f(length/n));
        indices.push(this.particle(p,invMass,flags));
        for(let i=0;i<n;i++) {
            p=add(p,step);
            const j=this.particle(p,1,flags);
            indices.push(j);
            this.spring(j-1,j,k,give);
            if(i) this.spring(j-2,j,k*.5,give);
        }
        this.ropes.push(indices);
        return indices;
    }
    plinth() {
        const center=mul(add(...bounds(this.x,4)),.5);
        center[1]=.5;
        this.collision.box([2,.5,2],center);
    }
    gun(speed) {this.emitters[0][9]=speed;this.emitters[0][11]=1;}
    emitter(p,dir,right,speed,width=8) {this.emitters.push([...p,...dir,...right,speed,width,1,0]);}
    async mesh(file) {
        if(!this.files.has(file)) this.files.set(file,loadMesh(file));
        return (await this.files.get(file)).copy();
    }
    async field(file,margin=.1,expand=0) {
        const [mesh,data]=await Promise.all([this.mesh(file),loadField(file.replace(/\.\w+$/,'.pfm'),expand)]);
        mesh.normalize(f(1-f(margin))).transform(1,vec(margin*.5));
        return this.collision.asset(5,mesh,data);
    }
    async body(file,position,scale,spacing,flags,options={}) {
        const {angle=0,jitter=.005,invMass=1,velocity=zero,stiffness=1,skin=true,rigid=true,
            skinOffset=zero,expand=0,color=null}=options;
        spacing=f(spacing);
        const key=[file,...vec(scale),angle,spacing,rigid].join('/');
        let template=this.templates.get(key);
        if(!template) {
            const mesh=(await this.mesh(file)).yaw(angle);
            const [lo,hi]=mesh.bounds();
            const factor=mul(vec(scale),f(1/Math.max(...sub(hi,lo))));
            mesh.transform(factor,times(mul(lo,-1),factor));
            const grid=lattice(mesh,spacing);
            const {n,voxels}=grid;
            const sdf=rigid?distanceField(voxels,n):null;
            const samples=[];
            for(let x=0;x<n;x++) for(let y=0;y<n;y++) for(let z=0;z<n;z++) {
                const index=z*n*n+y*n+x;
                if(!voxels[index]) continue;
                const delta=mul([x+.5,y+.5,z+.5],spacing);
                const normal=rigid?[...gradient(sdf,n,index),f(sdf[index]*grid.maxEdge)]:null;
                samples.push({delta,normal});
            }
            template={samples,mesh,lower:grid.lower,center:mul(add(grid.lower,grid.upper),.5)};
            this.templates.set(key,template);
        }
        const first=this.count,offset=add(vec(position),template.lower);
        for(const sample of template.samples) {
            const point=add(add(offset,sample.delta),mul(this.random.direction(),f(jitter)));
            this.particle(point,invMass,flags,velocity);
            if(rigid) this.rigidNormals.push(...sample.normal);
        }
        if(skin) {
            const {center}=template;
            const expansion=f(1+f(expand));
            const mesh=template.mesh.copy().transform(expansion,mul(center,-expansion))
                .transform(1,add(vec(position),center));
            const vertex=skinVertices(mesh,this.skins.length,this.x,first,this.count);
            for(let i=0;i<vertex.length;i+=16) for(let j=0;j<3;j++) vertex[i+j]+=skinOffset[j];
            const rgb=rigidPalette[(flags>>>0)%7];
            this.skins.push({vertex,mesh,color:color||[...mul(vec(rgb),1.25),1.25]});
        }
        if(rigid) this.rigid(first,stiffness);
        return first;
    }
    finish() {
        const p=this.params,c=this.collision,capacity=this.count+this.numExtraParticles;
        p.solidRestDistance=p.fluidRestDistance||p.solidRestDistance||p.radius;
        p.collisionDistance ||= f(.5*Math.max(p.solidRestDistance,p.fluidRestDistance));
        p.particleFriction ||= f(p.dynamicFriction*f(.1));
        p.shapeCollisionMargin ||= f(.5*p.collisionDistance);
        const [lo,hi]=bounds(this.x,4),pad=vec(p.collisionDistance);
        this.lower=sub(min(min(lo,c.lower),this.lower),pad);
        this.upper=add(max(max(hi,c.upper),this.upper),pad);
        const d=this.extraData;
        const params=d.params=F(77);
        layout.forEach((key,i)=>params[i]=p[key]);
        asInt(params)[0]=p.numIterations;
        asInt(params)[37]=p.diffuseBallistic;
        const low=this.lower,high=this.upper;
        params.set([...unit([-this.waveFloorTilt,1,0]),0,0,0,1,-low[2],1,0,0,-low[0],
            -1,0,0,high[0],0,0,-1,high[2],0,-1,0,high[1]],42);
        asInt(params).set([p.numPlanes,p.relaxationMode],74);
        params[76]=p.relaxationFactor;
        this.post?.(lo,hi);
        const a=this.lower,b=this.upper;
        const camera=[(a[0]+b[0])*.5,Math.min(b[1]*1.25,6),b[2]+Math.min(b[1],6)*2];
        this.centerCamera?.(camera);
        d.view=F([...camera,0,-pi/12,this.camSpeed,this.camNear,this.camFar,this.pointScale,this.blur,
            this.ior,this.ropeScale,this.drawPlaneBias,this.diffuseScale,this.diffuseMotionScale,
            this.fogDistance,this.lightDistance,this.windStrength,this.windFrequency,this.waveFrequency,this.waveAmplitude,dt]);
        d.lower=F(a);d.upper=F(b);d.clearColor=F(3);
        d.fluidColor=F(this.fluidColor);d.diffuseColor=F(this.diffuseColor);d.colors=F(this.colors.flat());
        d.emitters=F(this.emitters.flat());
        if([29,35,51,61].includes(this.id)) d.seeds=I([this.random.a,this.random.b]);
        d.x=F(4*capacity);d.x.set(this.x);
        d.vel=F(3*capacity);d.vel.set(this.vel);
        d.phase=I(capacity);asInt(d.phase).set(this.phase);
        if(this.ropes.length) d.ropes=I(this.ropes.flatMap(r=>[r.length,...r]));
        packConstraints(this,d,capacity);
        packSkins(this,d);
        // Some moving shapes are only attached by the first scene update.
        this.firstUpdate?.();
        c.pack(d);
        let buckets=1024;
        while(buckets<capacity*2) buckets*=2;
        d.meta=I([this.count,capacity,this.maxDiffuseParticles,this.maxNeighborsPerParticle,this.maxContactsPerParticle,
            this.numSubsteps,this.numSolidParticles,this.warmup,this.drawPoints,this.drawEllipsoids,this.drawMesh,
            this.drawCloth,this.drawDiffuse,this.drawRopes,this.clusters.some(r=>r.creep>0),c.shapes.length,
            this.clusters.length,this.triangles.length/3,this.balloons.length,buckets,this.emit,0,this.drawOpaque,
            this.featureMode,this.drawDensity]);
        return d;
    }
}
