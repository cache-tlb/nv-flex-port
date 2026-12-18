import {f,tau,zero,up,vec,add,sub,mul,cross,unit,bounds,at,rotateY,F} from './math.js';

async function read(path) {
    const response=await fetch(new URL('../data/'+path,import.meta.url));
    if(!response.ok) throw Error(path+' · HTTP '+response.status);
    return response;
}

export class Mesh {
    constructor(positions,indices,normals) {
        this.p=F(positions);
        this.i=new Uint32Array(indices);
        this.n=normals?F(normals):F(this.p.length);
    }
    copy() {return new Mesh(this.p,this.i,this.n);}
    bounds() {return bounds(this.p);}
    normals(equalWeight=false) {
        if(!equalWeight) this.n.fill(0);
        for(let j=0;j<this.i.length;j+=3) {
            const a=at(this.p,this.i[j]),b=at(this.p,this.i[j+1]),c=at(this.p,this.i[j+2]);
            const normal=cross(sub(b,a),sub(c,a));
            const n=equalWeight?unit(normal,up):normal;
            for(let k=0;k<3;k++) {
                const id=this.i[j+k];
                this.n.set(add(at(this.n,id),n),3*id);
            }
        }
        return this.finishNormals();
    }
    finishNormals() {
        for(let i=0;i<this.n.length;i+=3) this.n.set(unit(at(this.n,i/3),up),i);
        return this;
    }
    // Native Mesh::Transform applies the linear part to stored normals too.
    transform(scale=1,translation=zero,rotation=null) {
        const s=vec(scale),t=vec(translation);
        for(let i=0;i<this.p.length;i+=3) {
            if(rotation) {
                this.p.set(rotation(at(this.p,i/3)),i);
                this.n.set(rotation(at(this.n,i/3)),i);
            }
            for(let j=0;j<3;j++) {
                this.p[i+j]=f(this.p[i+j]*s[j])+t[j];
                this.n[i+j]*=s[j];
            }
        }
        return this;
    }
    normalize(size=1) {
        const [lo,hi]=this.bounds();
        return this.transform(1,mul(lo,-1)).transform(f(f(size)/Math.max(...sub(hi,lo))));
    }
    yaw(a) {return a?this.transform(1,zero,v=>rotateY(v,a)):this;}
    flip() {
        for(let i=0;i<this.i.length;i+=3) [this.i[i],this.i[i+1]]=[this.i[i+1],this.i[i]];
        return this.normals();
    }
}
function triangulate(out,face) {
    if(face.length!==3 && face.length!==4) throw Error('Expected a triangle or quad');
    out.push(face[0],face[1],face[2]);
    if(face.length===4) out.push(face[2],face[3],face[0]);
}
function ply(text) {
    const lines=text.trim().split(/\r?\n/);
    const count=Number(text.match(/element vertex (\d+)/)[1]);
    const faces=Number(text.match(/element face (\d+)/)[1]);
    let cursor=lines.indexOf('end_header')+1;
    if(!cursor || !text.includes('format ascii')) throw Error('Expected ASCII PLY');
    const p=F(count*3),n=F(count*3),idx=[];
    for(let i=0;i<count;i++) p.set(lines[cursor++].trim().split(/\s+/,3).map(Number),3*i);
    for(let i=0;i<faces;i++) {
        const [size,...vertices]=lines[cursor++].trim().split(/\s+/).map(Number);
        const face=vertices.slice(0,size);
        triangulate(idx,face);
        const a=at(p,face[0]);
        const normal=unit(cross(sub(at(p,face[1]),a),sub(at(p,face[2]),a)),up);
        for(const id of face) n.set(add(at(n,id),normal),id*3);
    }
    return new Mesh(p,idx,n).finishNormals();
}
function obj(text) {
    const raw=[],normals=[],keys=new Map(),p=[],idx=[],n=[];
    for(const line of text.split(/\r?\n/)) {
        const [tag,...values]=line.trim().split(/\s+/);
        if(tag==='v') raw.push(values.slice(0,3).map(Number));
        if(tag==='vn') normals.push(values.slice(0,3).map(Number));
        if(tag!=='f') continue;
        const face=values.map(token=>{
            if(!keys.has(token)) {
                const [v,,vn]=token.split('/');
                keys.set(token,p.length/3);
                p.push(...raw[Number(v)-1]);
                n.push(...(normals[Number(vn)-1]||zero));
            }
            return keys.get(token);
        });
        triangulate(idx,face);
    }
    return new Mesh(p,idx,n).normals(true);
}
export async function loadMesh(path) {
    const file=await read(path);
    if(path.endsWith('.obj')) return obj(await file.text());
    if(path.endsWith('.ply')) return ply(await file.text());
    // testzone.bin is the original level mesh, with two counts followed by
    // XYZ positions, XYZ normals, then unsigned triangle indices.
    if(path.endsWith('.bin')) {
        const buffer=await file.arrayBuffer();
        const [vertices,count]=new Uint32Array(buffer,0,2);
        return new Mesh(new Float32Array(buffer,8,3*vertices),
            new Uint32Array(buffer,8+24*vertices,count),new Float32Array(buffer,8+12*vertices,3*vertices));
    }
    throw Error('Unknown model format '+path);
}
export async function loadField(path,expand=0) {
    const raw=new Uint8Array(await (await read(path)).arrayBuffer());
    let end=0;
    for(let i=0;i<3;i++) end=raw.indexOf(10,end)+1;
    const [magic,x,y,z]=new TextDecoder().decode(raw.subarray(0,end)).split(/\s+/);
    if(magic!=='PF'||raw.length-end!==x*y*z*4) throw Error('Invalid 3D PFM '+path);
    const out=F(4+x*y*z);
    out.set([x,y,z,0]);
    new Uint8Array(out.buffer,16).set(raw.subarray(end));
    if(expand) for(let i=4;i<out.length;i++) out[i]+=expand;
    return out;
}
export function disc(radius,segments) {
    const mesh=new Mesh(3*(1+segments),3*segments);
    mesh.n.set(up);
    for(let i=1;i<=segments;i++) {
        const a=f(i/segments*tau),next=i%segments+1;
        mesh.p.set([radius*f(Math.sin(a)),0,radius*f(Math.cos(a))],3*next);
        mesh.n.set(up,3*next);
        mesh.i.set([0,i,next],3*(i-1));
    }
    return mesh;
}
