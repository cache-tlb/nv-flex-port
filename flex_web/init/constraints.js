import {f,F,I,asInt,zero,up,at,sub,add,mul,cross,unit} from './math.js';

function adjacency(total,indices) {
    const offsets=new Int32Array(total+1);
    for(const index of indices) offsets[index+1]++;
    for(let i=1;i<=total;i++) offsets[i]+=offsets[i-1];
    return offsets;
}

export function packConstraints(s,d,capacity) {
    const springs=s.springs,faces=s.triangles;
    if(springs.length) {
        const indices=new Int32Array(springs.length/2);
        for(let i=0;i<springs.length;i+=4) indices.set([springs[i],springs[i+1]],i/2);
        const starts=adjacency(capacity,indices);
        d.springStarts=I(starts);
        const edges=d.edges=F(3*indices.length),other=asInt(edges);
        for(let i=0;i<indices.length;i++) {
            const k=3*starts[indices[i]]++;
            other[k]=indices[i^1];
            edges[k+1]=springs[2*(i&~1)+2];
            edges[k+2]=springs[2*(i&~1)+3];
        }
        if(s.tear) {
            d.springs=F(springs);
            const ids=asInt(d.springs);
            for(let i=0;i<indices.length;i++) ids[2*(i&~1)+(i&1)]=indices[i];
        }
    }
    const normals=d.normals=F(capacity*4);
    if(faces.length) {
        const starts=adjacency(capacity,faces);
        d.triStarts=I(starts);
        const incident=new Int32Array(faces.length),tris=new Int32Array(4*faces.length/3);
        for(let i=0;i<faces.length;i+=3) {
            const a=faces[i],b=faces[i+1],c=faces[i+2];
            tris.set([a,b,c,-1],4*i/3);
            const normal=cross(sub(s.pos(b),s.pos(a)),sub(s.pos(c),s.pos(a)));
            for(const j of [a,b,c]) {
                incident[starts[j]++]=i/3;
                for(let k=0;k<3;k++) normals[j*4+k]+=normal[k];
            }
        }
        if(s.balloons.length) {
            const data=d.balloons=F(8*s.balloons.length);
            s.balloons.forEach(({start,count,volume,scale},index)=>{
                asInt(data).set([start,count],8*index);
                data.set([volume,scale],8*index+2);
                for(let i=start;i<start+count;i++) tris[4*i+3]=index;
            });
        }
        d.tri=I(incident);d.faces=I(tris);
    }
    for(let i=0;i<s.count;i++) normals.set(unit(at(normals,i,4),up),4*i);
    if(!s.clusters.length) return;
    const total=s.clusters.reduce((n,c)=>n+c.ids.length,0), count=s.clusters.length;
    const particles=new Int32Array(total);
    let cursor=0,offset=zero;
    for(const c of s.clusters) {particles.set(c.ids,cursor);cursor+=c.ids.length;}
    const starts=adjacency(capacity,particles);
    d.clusterStarts=I(starts);
    d.local=F(total*4);d.membership=F(total*4);
    d.clusters=F(count*8);d.center=F(count*3);d.rotation=F(count*4);
    const members=asInt(d.local),links=asInt(d.membership);
    if(s.rigidNormals.length) d.rigidNormals=F(s.rigidNormals);
    // Calculate centers relative to the entire rest buffer, including
    // the reserved tail, to retain precision when the scene is translated.
    if(s.clusters.some(c=>!c.center)) {
        for(let i=0;i<s.count;i++) offset=add(offset,s.pos(i));
        offset=mul(offset,f(1/capacity));
    }
    cursor=0;
    s.clusters.forEach(({ids,stiffness,threshold,creep,center},i)=>{
        if(!center) {
            center=zero;
            for(const j of ids) center=add(center,sub(s.pos(j),offset));
            center=add(mul(center,f(1/ids.length)),offset);
        }
        asInt(d.clusters).set([cursor,ids.length],8*i);
        d.clusters.set([stiffness,threshold,creep],8*i+2);
        d.center.set(center,3*i);d.rotation[4*i+3]=1;
        for(const j of ids) {
            const link=4*starts[j]++;
            d.local.set(sub(s.pos(j),center),4*cursor);
            members[4*cursor+3]=j;
            links[link]=i;links[link+1]=cursor;
            d.membership[link+2]=stiffness;
            cursor++;
        }
    });
}

export function packSkins(s,d) {
    let offset=0;
    if(s.skins.length) {
        const count=s.skins.reduce((a,b)=>a+b.vertex.length,0);
        d.skin0V=F(count);d.skin0colors=F(count/4);
        d.skin0I=I(s.skins.reduce((a,b)=>a+b.mesh.i.length,0));
        const indices=asInt(d.skin0I);
        let index=0;
        for(const {mesh,vertex,color} of s.skins) {
            for(const j of mesh.i) indices[index++]=offset+j;
            d.skin0V.set(vertex,16*offset);
            for(let j=0;j<vertex.length/16;j++) d.skin0colors.set(color,4*(offset+j));
            offset+=vertex.length/16;
        }
        d.skin0C=F(s.meshColor);
    }
    s.softSkins.forEach(({mesh,vertex,color,pivots},id)=>{
        const key='skin'+id;
        d[key+'V']=vertex;d[key+'I']=I(mesh.i);
        d[key+'C']=F(color);d[key+'A']=F(pivots.flat());
    });
}

// Keep four nearest joints in input order for equal distances.
export function skinVertices(mesh,body,positions,first,last,soft=null) {
    const vertex=F(16*mesh.p.length/3),ids=asInt(vertex);
    const best=F(4),joints=new Int32Array(4);
    const infinite=f(3.4028234663852886e38);
    for(let i=0;i<mesh.p.length;i+=3) {
        const p=at(mesh.p,i/3),k=i/3*16;
        vertex.set(p,k);ids[k+3]=body;vertex.set(at(mesh.n,i/3),k+4);
        best.fill(infinite);joints.fill(-1);
        for(let j=first;j<last;j++) {
            const x=f(p[0]-positions[j*4]),y=f(p[1]-positions[j*4+1]),z=f(p[2]-positions[j*4+2]);
            const distance=f(f(f(x*x)+f(y*y))+f(z*z));
            if(distance>=best[3] || (soft && distance>soft.limit)) continue;
            let h=3;
            while(h && distance<best[h-1]) {
                best[h]=best[h-1];joints[h]=joints[h-1];h--;
            }
            best[h]=distance;joints[h]=j;
        }
        let sum=0;
        for(let h=0;h<4;h++) {
            best[h]=soft?soft.weight(best[h],joints[h]):f(1/f(f(.1)+f(Math.pow(best[h],.125))));
            sum=f(sum+best[h]);
        }
        ids.set(joints,k+8);
        for(let h=0;h<4;h++) vertex[k+12+h]=sum?best[h]/sum:0;
    }
    return vertex;
}
