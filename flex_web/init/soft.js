import {f,F,asInt,zero,vec,at,sub,add,mul,min,max,len,Random} from './math.js';
import {phase,self,filter,rigidPalette} from './builder.js';
import {skinVertices} from './constraints.js';
import {orderBy} from './order.js';
import {lattice} from './volume.js';

// SweepAndPrune uses the longest axis and a strict spherical boundary.
function sweep(points) {
    let lo=vec(Infinity),hi=vec(-Infinity);
    for(const p of points) {lo=min(lo,p);hi=max(hi,p);}
    const [x,y,z]=sub(hi,lo),axis=x>y && x>z?0:y>z?1:2;
    const order=orderBy(Uint32Array.from({length:points.length},(_,i)=>i),i=>points[i][axis]);
    // The volume pass scans millions of positions. Store them contiguously
    // in sweep order without changing the order of the sums below.
    const coords=F(points.length*3);
    order.forEach((id,i)=>coords.set(points[id],3*i));
    function query(center,radius) {
        const l=f(center[axis]-radius),h=f(center[axis]+radius),rr=f(radius*radius);
        let a=0,b=order.length;
        while(a<b) {
            const mid=(a+b)>>1;
            if(coords[3*mid+axis]<l) a=mid+1;
            else b=mid;
        }
        const result=[];
        for(let i=a;i<order.length;i++) {
            const j=3*i;
            if(coords[j+axis]>h) break;
            const dx=f(coords[j]-center[0]);
            if(Math.abs(dx)>=radius) continue;
            const dy=f(coords[j+1]-center[1]);
            if(Math.abs(dy)>=radius) continue;
            const dz=f(coords[j+2]-center[2]);
            if(f(f(f(dx*dx)+f(dy*dy))+f(dz*dz))<rr) result.push(order[i]);
        }
        return result;
    }
    return {order,query};
}

function mean(points,ids) {
    let p=zero;
    for(const i of ids) p=add(p,points[i]);
    return mul(p,f(1/ids.length));
}

function clusters(points,radius,smoothing=0) {
    const {query}=sweep(points),used=new Uint8Array(points.length),result=[];
    // Stable priority sort followed by pop_back. All priorities are zero.
    for(let i=points.length-1;i>=0;i--) {
        if(used[i]) continue;
        let ids=query(points[i],radius);
        for(const j of ids) used[j]=1;
        let center=mean(points,ids);
        if(smoothing>0) {
            ids=query(center,smoothing);
            if(!ids.length) continue;
            center=mean(points,ids);
        }
        result.push({center,ids});
    }
    return result;
}

function sample(mesh,radius,surface) {
    const spacing=f(radius/4),samples=[];
    const {n,lower,voxels}=lattice(mesh,spacing);
    for(let x=0;x<n;x++) for(let y=0;y<n;y++) for(let z=0;z<n;z++)
        if(voxels[z*n*n+y*n+x]) samples.push(add(lower,mul([x+.5,y+.5,z+.5],spacing)));
    if(surface) {
        for(let j=0;j<mesh.p.length/3;j++) samples.push(at(mesh.p,j));
        const rng=new Random();
        for(let i=0;i<50000*surface;i++) {
            const t=3*(rng.next()%(mesh.i.length/3));
            const u=rng.range(),v=f(rng.range()*f(1-u)),w=f(f(1-u)-v);
            const vertex=j=>at(mesh.p,mesh.i[t+j]);
            samples.push(add(add(mul(vertex(0),u),mul(vertex(1),v)),mul(vertex(2),w)));
        }
    }
    return clusters(samples,radius).map(c=>c.center);
}

async function instance(s,r,config) {
    const {file,scale,translation=[0,1,0],spacing=1,radius=0,stiffness=.5,
        link=0,global=0,creep=0,threshold=0,surface=0,color=[.5,.5,1],falloff=2}=config;
    const mesh=(await s.mesh(file)).normalize().transform(mul(vec(scale),r),translation);
    let offset=zero;
    for(let i=0;i<mesh.p.length/3;i++) offset=add(offset,at(mesh.p,i));
    offset=mul(offset,f(3/mesh.p.length));
    const points=sample(mesh.copy().transform(1,mul(offset,-1)),r,surface);
    const shapes=clusters(points,f(spacing*r),f(radius*r));
    const base=s.count,body=s.clusters.length,flags=phase(s.softSkins.length,self|filter);
    for(const p of points) s.particle(add(p,offset),1,flags);
    if(link) {
        const {query}=sweep(points);
        for(const [i,p] of points.entries()) for(const j of query(p,f(link*r))) {
            if(i!==j) s.spring(base+i,base+j,1,0,len(sub(p,points[j])));
        }
    }
    if(global) {
        const ids=points.map((_,i)=>i);
        shapes.push({center:mean(points,ids),ids,stiffness:global});
    }
    const pivots=[];
    for(const shape of shapes) {
        pivots.push(add(shape.center,offset));
        s.cluster(shape.ids.map(i=>i+base),shape.stiffness??stiffness,pivots.at(-1),threshold,creep);
    }
    // Bone indices are local to this instance. Equal distances are resolved
    // in sweep order, including the extra global cluster in plastic scenes.
    const {order}=sweep(pivots);
    const centers=F(4*pivots.length);
    order.forEach((j,i)=>centers.set(pivots[j],4*i));
    const vertex=skinVertices(mesh,body,centers,0,pivots.length,{
        limit:100*100,
        weight:(d,j)=>j<0?0:f(1/f(f(Math.pow(d,falloff))+f(.0001)))
    });
    const joints=asInt(vertex);
    for(let i=0;i<vertex.length;i+=16) for(let j=i+8;j<i+12;j++) if(joints[j]>=0) joints[j]=order[joints[j]];
    s.softSkins.push({mesh,vertex,pivots,color});
}

function instances(id,r) {
    const plastic={global:1,threshold:.0015,stiffness:0,scale:10};
    const bunny={...plastic,file:'bunny.ply',creep:.15,translation:[0,5,0]};
    switch(id) {
        case 1:return Array.from({length:3},(_,i)=>({file:'softs/octopus.obj',scale:32,spacing:2.75,
            radius:3,stiffness:.15,surface:1,translation:[0,1+f(i*33*r),0]}));
        case 2:return [{file:'teapot.ply',scale:25,spacing:3,stiffness:.1}];
        case 3:return [{file:'rope.obj',scale:50,spacing:1.5,stiffness:.55}];
        case 4:return [{file:'box_ultra_high.ply',scale:[20,.2,20],radius:2,stiffness:.2,link:2,falloff:1}];
        case 5:return [{file:'bowl_high.ply',scale:10,spacing:2,radius:2,stiffness:.55}];
        case 6:return Array.from({length:3},(_,z)=>({file:'box_very_high.ply',scale:[20,2,2],spacing:2,
            radius:2,stiffness:f(f(.225)*(z+1))**2,translation:[-.3,1,-z*3*r]}));
        case 7:return [{file:'armadillo.ply',scale:25,spacing:3}];
        case 8:return [{file:'bunny.ply',scale:20,spacing:3.5,stiffness:.2}];
        case 9:return Array.from({length:10},(_,i)=>({...bunny,translation:[0,5+f(i*11*r),0],color:rigidPalette[i%7]}));
        case 10:return [bunny,{...bunny,translation:[2,5,0],creep:.30}];
        case 11:return Array.from({length:8},(_,i)=>({...plastic,file:i%2?'sphere.ply':'box_high.ply',
            spacing:1.5,creep:.25,translation:[0,i+1,0]}));
    }
}

export async function soft(s) {
    s.featureMode=1;
    const r=f(s.id===4 ? .05 : .1);
    s.set({radius:r*1.5,dynamicFriction:.35,particleFriction:.25,numIterations:4,collisionDistance:r*.75});
    Object.assign(s,{windStrength:0,drawPoints:0,lightDistance:3});
    for(const config of instances(s.id,r)) await instance(s,r,config);
    if(s.id===9 || s.id===10) s.plinth();
    for(let i=0;i<s.count;i++) if(s.x[i*4+1]<0 || (s.id===6 && s.x[i*4]<r)) s.x[i*4+3]=0;
    if(s.id===6) {
        s.set({numPlanes:2});
        s.post=()=>s.extraData.params.set([1,0,0,0],46);
    }
}
