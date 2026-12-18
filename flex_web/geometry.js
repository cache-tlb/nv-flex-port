import {ints} from './gpu.js';
import {add,cross,mul,unit} from './math.js';

const white=[1,1,1], gray=[.9,.9,.9], origin=[0,0,0], identity=[0,0,0,1];
function quad(mesh,p,n,u,v) {
    const i=mesh.P.length/3;
    for(const [a,b] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
        mesh.P.push(...add(p,add(mul(u,a),mul(v,b))));
        mesh.N.push(...n);
    }
    mesh.I.push(i,i+1,i+2,i,i+2,i+3);
}
function box() {
    const mesh={P:[],N:[],I:[]};
    for(const n of [[1,0,0],[0,1,0],[0,0,1],[-1,0,0],[0,-1,0],[0,0,-1]]) {
        const u=Math.abs(n[1]) ? [1,0,0] : [0,1,0];
        quad(mesh,n,n,u,cross(n,u));
    }
    return mesh;
}
function capsule(radius,half) {
    const mesh={P:[],N:[],I:[]};
    for(let i=0;i<=21;i++) {
        const a=(i>10?i-1:i)*Math.PI/20-Math.PI/2;
        for(let j=0;j<=20;j++) {
            const b=j*Math.PI/10;
            const n=[Math.sin(a),Math.cos(a)*Math.cos(b),Math.cos(a)*Math.sin(b)];
            mesh.P.push(...add(mul(n,radius),[i>10?half:-half,0,0]));
            mesh.N.push(...n);
            const k=i*21+j;
            if(i<21 && j<20) mesh.I.push(k,k+1,k+21,k+1,k+22,k+21);
        }
    }
    return mesh;
}
export function clothIndices(data) {
    const f=ints(data.faces);
    const result=new Uint32Array(f.length*3/4);
    for(let i=0;i<result.length;i++) result[i]=f[i+Math.floor(i/3)];
    return result;
}

export class Geometry {
    constructor(s) {
        const {data:d,m,ip}=s;
        this.s=s;
        this.cache=new Map();
        this.items=[];
        this.objects=new Float32Array(16*(m[15]+128+(s.id===35?m[1]:0)));
        s.allocate('objects',this.objects);
        this.planes=[];
        for(let i=0;i<ip[74];++i) {
            const n=Array.from(s.p.slice(42+4*i,45+4*i));
            const u=unit(cross(n,Math.abs(n[1])>.9?[1,0,0]:[0,1,0]));
            const mesh={P:[],N:[],I:[]};
            const v=cross(n,u);
            for(let a=-3;a<=3;a++) for(let b=-3;b<=3;b++)
                quad(mesh,add(mul(u,a*400),mul(v,b*400)),n,mul(u,200),mul(v,200));
            const item=this.add(this.mesh('plane'+i,mesh),'plane',gray,1);
            this.planes.push({item,n});
        }
        this.shapes=[];
        for(let i=0;i<m[15];++i) {
            const shape=d.shapes.subarray(i*24,i*24+24),flags=ints(shape)[20],kind=flags&7;
            const scale=Array.from(shape.slice(16,19));
            let mesh;
            if(kind===2) mesh=this.mesh('box',box());
            else if(kind<=1) {
                const half=kind===1?scale[1]:0;
                mesh=this.mesh('capsule'+scale[0]+'_'+half,capsule(scale[0],half));
                scale.fill(1);
            } else {
                const key='shape'+kind+'_'+ints(d.shapeIDs)[i];
                if(!d[key+'P']) continue;
                mesh=this.mesh(key);
                if(kind===5) scale.fill(scale[0]);
            }
            const item=this.add(mesh,kind>=3?'gpuShape':'shape',flags&16?[.6,1,.6]:gray,flags&16?2:0);
            this.objects.set(scale,item*16+8);
            this.shapes.push({item,shape});
        }
        for(let i=0;d['skin'+i+'I'];i++) {
            const key='skin'+i;
            this.add(this.mesh(key),'skin',d[key+'colors']?white:d[key+'C']);
        }
        if(m[17]) {
            const cloth={p:s.buffers.x,n:s.buffers.normals,index:s.allocate('clothIndex',clothIndices(d)),
                color:s.allocate('clothWhite',new Float32Array(m[1]*4).fill(1)),count:m[17]*3,cloth:true};
            const count=s.id===61?4:m[18]||1;
            for(let i=0;i<count;i++) {
                const start=m[18]?ints(d.balloons)[8*i]*3:i*cloth.count/count;
                const size=m[18]?ints(d.balloons)[8*i+1]*3:cloth.count/count;
                const item=this.add({...cloth,count:size,start},'cloth',white,m[18]?10+i%6:count===1?13:12+i);
                if(m[18]) this.objects[item*16+3]=s.p[4]*.35;
            }
        }
        if(d.ropes) {
            const edges=[],list=ints(d.ropes);
            for(let i=0,j=0;i<list.length;j++) {
                const count=list[i++];
                for(let k=1;k<count;k++) {
                    edges.push(list[i+Math.max(0,k-2)],list[i+k-1],list[i+k],list[i+Math.min(count-1,k+1)],
                        j,0,0,0);
                }
                i+=count;
            }
            s.allocate('links',new Uint32Array(edges));
            this.links=edges.length/8;
        }
        this.debrisCount=0;
        // The fixed-function depth-only pass in surface.cpp draws GPU
        // meshes without binding the objectTransform shader uniform.
        this.maskIdentity=0;
        this.objects.set([...origin,0,...identity,...white,-1,...white,0],16*this.maskIdentity);
        this.update();
    }
    mesh(key,raw) {
        if(this.cache.has(key)) return this.cache.get(key);
        const s=this.s,d=s.data;
        const idx=new Uint32Array(raw?.I || ints(d[key+'I']));
        const mesh={index:s.allocate(key+'I',idx),count:idx.length};
        let count;
        if(d[key+'V']) {
            mesh.p=mesh.n=s.buffers[key];
            count=d[key+'V'].length/16;
            mesh.skinned=true;
        } else {
            const p=new Float32Array(raw?.P || d[key+'P']);
            const n=new Float32Array(raw?.N || d[key+'N']);
            count=p.length/3;
            mesh.p=s.allocate(key+'P',p);
            mesh.n=s.allocate(key+'N',n,p.byteLength);
        }
        mesh.color=s.allocate(key+'Color',d[key+'colors'] || new Float32Array(count*4).fill(1));
        this.cache.set(key,mesh);
        return mesh;
    }
    add(mesh,type,color,kind=0) {
        const id=this.items.length+1;
        this.objects.set([...origin,0,...identity,...white,-1,...color,kind],16*id);
        this.items.push({mesh,type,id});
        return id;
    }
    update() {
        const {data,p,debris}=this.s;
        for(const [i,{item,n}] of this.planes.entries())
            this.objects.set(mul(n,data.view[12]-p[45+4*i]),item*16);
        for(const {item,shape} of this.shapes) {
            this.objects.set(shape.subarray(0,8),item*16);
            this.objects[item*16+3]=0;
        }
        while(debris && this.debrisCount<debris.length) {
            const id=this.debrisCount++;
            const key=debris[id];
            const item=this.add(this.mesh(key),'skin',data.colors.subarray(4*Number(key.slice(6)),4*Number(key.slice(6))+3));
            this.objects.set(data[key+'C'],item*16);
            this.objects[item*16+11]=id;
        }
        this.s.write('objects',this.objects.subarray(0,16*(this.items.length+1)));
    }
}
