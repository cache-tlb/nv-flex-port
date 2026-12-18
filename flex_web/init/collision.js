import {f,F,I,asInt,at,add,sub,mul,times,cross,dot,unit,vec,min,max,zero,identity,rotate} from './math.js';
import {orderBy} from './order.js';
import {Mesh} from './mesh.js';

// Flatten the triangle hierarchy in pre-order with relative escape offsets
// in units of vec4, matching the layout traversed by collide.wgsl.
function tree({p,i}) {
    const order=Uint32Array.from({length:i.length/3},(_,k)=>k);
    const data=[];
    function node(first,last) {
        const base=data.length;
        const low=vec(Infinity),high=vec(-Infinity);
        for(let k=first;k<last;k++) for(let j=3*order[k];j<3*order[k]+3;j++) {
            for(let axis=0;axis<3;axis++) {
                const x=p[3*i[j]+axis];
                low[axis]=Math.min(low[axis],x);high[axis]=Math.max(high[axis],x);
            }
        }
        data.push(...low,0,...high,0);
        if(last-first<=4) {
            data[base+7]=last-first;
            for(let k=first;k<last;k++) for(let j=3*order[k];j<3*order[k]+3;j++) data.push(...at(p,i[j]),0);
        } else {
            const size=sub(high,low),axis=size.indexOf(Math.max(...size));
            const center=t=>f(f(p[3*i[3*t]+axis]+p[3*i[3*t+1]+axis])+p[3*i[3*t+2]+axis]);
            const mid=(first+last)>>1;
            orderBy(order,center,first,last,mid);
            node(first,mid);node(mid,last);
        }
        data[base+3]=(data.length-base)/4;
    }
    node(0,order.length);
    return F(data);
}

const directions=[[1,0,0],[0,1,0],[0,0,1],[-1,0,0],[0,-1,0],[0,0,-1],
    [1,1,0],[-1,-1,0],[1,0,1],[-1,0,-1],[0,1,1],[0,-1,-1]];
function det(a,b,c,d) {
    const triple=(p,q,r)=>dot(cross(p,q),r);
    return f(f(f(f(a[3]*triple(b,c,d))-f(b[3]*triple(a,c,d)))+f(c[3]*triple(a,b,d)))-f(d[3]*triple(a,b,c)));
}
function intersection(a,b,c) {
    const p=add(add(mul(cross(b,c),a[3]),mul(cross(c,a),b[3])),mul(cross(a,b),c[3]));
    return mul(p,f(1/dot(a,cross(c,b))));
}

// Incremental convex hull in dual space. An oriented edge and its reverse
// have consecutive IDs; each surviving triangle represents a plane triple.
function hull(planes) {
    const points=planes.slice(),vertices=[],edges=[],faces=[];
    const connect=(a,b)=>{edges[a].next=b;edges[b].prev=a;};
    function triangle(a,b,c) {
        const vs=[a,b,c],ids=[],prev=[],next=[];
        for(let i=0;i<3;i++){
            const v=vs[i],w=vs[(i+1)%3];
            let h=vertices[v];
            while(h!=null && edges[h].v!==w) {
                h=edges[h^1].next;
                if(h===vertices[v]) {h=null;break;}
            }
            if(h==null) {
                h=edges.length;
                edges.push({v:w},{v});
            }
            ids.push(h);prev.push(edges[h].prev);next.push(edges[h].next);
        }
        for(let i=0;i<3;i++) {
            const j=(i+1)%3, h=ids[i];
            edges[h].face=faces.length;
            connect(h,ids[j]);
            if(next[j]==null) connect(ids[j]^1,next[i]??(h^1));
            if(prev[i]==null) connect(prev[j]??(ids[j]^1),h^1);
            if(edges[h^1].face==null) vertices[vs[j]]=h^1;
        }
        faces.push(ids[2]);
    }
    function remove(face) {
        let h=faces[face],result=Infinity;
        for(let i=0;i<3;i++) {
            const front=edges[h],back=edges[h^1];
            front.face=null;
            if(back.face==null) {
                const a=front.prev,b=back.next,c=back.prev,d=front.next;
                connect(a,b);connect(c,d);
                vertices[back.v]=(a^1)===b?null:b;
                vertices[front.v]=(c^1)===d?null:d;
            } else {vertices[back.v]=h;result=front.v;}
            h=front.next;
        }
        faces[face]=null;
        return result;
    }
    function triple(h) {
        const a=edges[h],b=edges[a.next],c=edges[b.next];
        return [points[a.v],points[b.v],points[c.v]];
    }
    triangle(0,1,2);triangle(0,3,1);triangle(1,3,2);triangle(2,3,0);
    if(det(points[3],...triple(faces[0]))<-.001) [points[0],points[1]]=[points[1],points[0]];
    for(let i=4;i<points.length;i++) {
        let v=Infinity;
        for(let j=0;j<faces.length;j++) {
            if(faces[j]!=null && det(points[i],...triple(faces[j]))<-.001) v=Math.min(v,remove(j));
        }
        if(!isFinite(v)) continue;
        for(let h=0;vertices[v]==null && h<edges.length;h+=2)
            if((edges[h].face==null)!==(edges[h+1].face==null)) v=edges[h].v;
        const first=v;
        do {
            const w=edges[vertices[v]].v;
            triangle(v,w,i);
            v=w;
        } while(v!==first && faces.length<200);
    }
    const corners=faces.map(h=>h==null?null:intersection(...triple(h)));
    const p=[],n=[],idx=[];
    for(let h of vertices) {
        if(h==null) continue;
        const ring=[],start=h;
        do {
            ring.push(corners[edges[h].face]);
            h=edges[h].prev^1;
        } while(h!==start);
        for(let k=2;k<ring.length;k++) {
            const a=ring[0],b=ring[k],c=ring[k-1],normal=unit(cross(sub(b,a),sub(c,a)));
            p.push(...a,...b,...c);
            n.push(...normal,...normal,...normal);
            idx.push(idx.length,idx.length+1,idx.length+2);
        }
    }
    return new Mesh(p,idx,n);
}

export const channels=0x7f000000;
export class Colliders {
    constructor() {
        this.assets=[];
        this.shapes=[];
        this.lower=vec(Infinity);this.upper=vec(-Infinity);
    }
    asset(kind,mesh,data) {
        const a={id:this.assets.length+1,kind,mesh,data};
        this.assets.push(a);
        return a;
    }
    triangle(mesh) {return this.asset(4,mesh,tree(mesh));}
    convex(random,n,position,lo,hi,q=identity) {
        const planes=directions.slice(0,n).map(v=>[...unit(v),-random.range(lo,hi)]);
        this.place(this.asset(3,hull(planes),F(planes.flat())),position,q);
    }
    place(asset,p=zero,q=identity,size=1) {
        const scale=vec(size),sdf=asset.kind===5;
        const [lo,hi]=sdf?[zero,vec(1)]:asset.mesh.bounds();
        this.add(asset.kind,p,q,sdf?[scale[0]]:scale,times(lo,scale),times(hi,scale),channels,asset);
    }
    box(extent,pos=zero,q=identity,flags=channels) {
        const e=vec(extent);
        this.add(2,pos,q,e,mul(e,-1),e,flags);
    }
    sphere(radius,pos,q=identity) {
        this.add(0,pos,q,[radius],vec(-radius),vec(radius));
    }
    capsule(radius,half,pos,q=identity) {
        const e=vec([radius+half,radius,radius]);
        this.add(1,pos,q,[radius,half],mul(e,-1),e);
    }
    add(kind,pos,q,geo,lo,hi,flags=channels,asset=null) {
        const p=vec(pos);
        this.shapes.push({kind,p,q,geo,flags,asset});
        const mid=mul(add(lo,hi),.5),size=sub(hi,lo);
        let offset=zero,ext=zero;
        for(let i=0;i<3;i++) {
            const axis=rotate(directions[i],q);
            offset=add(offset,mul(axis,mid[i]));
            ext=add(ext,mul(axis.map(Math.abs),size[i]));
        }
        const center=add(p,offset);
        this.lower=min(this.lower,sub(center,mul(ext,.5)));
        this.upper=max(this.upper,add(center,mul(ext,.5)));
    }
    pack(d) {
        if(!this.shapes.length) return;
        const buffer=d.shapes=F(24*this.shapes.length);
        const ids=d.shapeIDs=I(this.shapes.length);
        let start=0;
        const assets=this.assets.slice().sort((a,b)=>a.kind-b.kind);
        if(assets.length) d.geometry=F(assets.reduce((n,a)=>n+a.data.length,0));
        for(const a of assets) {
            a.offset=start/4;
            d.geometry.set(a.data,start);start+=a.data.length;
            const key='shape'+a.kind+'_'+a.id;
            d[key+'P']=a.mesh.p;d[key+'N']=a.mesh.n;d[key+'I']=I(a.mesh.i);
        }
        this.shapes.forEach(({kind,p,q,geo,flags,asset},i)=>{
            const k=i*24;
            buffer.set([...p,0,...q,...p,0,...q,...geo],k);
            asInt(buffer)[k+20]=flags|kind;
            if(asset) {
                asInt(buffer)[k+16+geo.length]=asset.id;
                asInt(buffer).set([asset.offset,asset.data.length/4],k+21);
                asInt(ids)[i]=asset.id;
            }
        });
    }
}
