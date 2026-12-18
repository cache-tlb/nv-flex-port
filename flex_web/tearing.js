import {ints} from './gpu.js';
import {clothIndices} from './geometry.js';

// Tearing changes mesh topology. Test strain on the device and transfer a
// bit per constraint. Only fetch particles on frames that need a split.
export class Tearing {
    constructor(s,random) {
        this.s=s;
        this.balloons=s.id===61;
        this.limit=new Float32Array([4,4,4,4,-1,+this.balloons]);
        if(!this.balloons) this.limit.fill(3,0,4);
        this.count=s.data.springs.length/4;
        this.faces=ints(s.data.faces);
        this.phase=ints(s.data.phase);
        this.rest=s.data.x.slice();
        this.firstFluid=this.balloons?s.m[6]:s.n;
        this.random=random;
        s.allocate('springs',s.data.springs);
        s.allocate('strainLimit',this.limit);
        s.allocate('torn',null,Math.ceil(this.count/32)*4);
    }
    async update(pick) {
        const {s,limit}=this;
        if(s.n>=s.m[1]) return;
        limit[4]=pick?.index??-1;
        s.write('strainLimit',limit);
        const encoder=s.device.createCommandEncoder();
        encoder.clearBuffer(s.buffers.torn);
        const pass=encoder.beginComputePass();
        s.dispatch(pass,'strain',this.count);
        pass.end();
        s.device.queue.submit([encoder.finish()]);
        const flags=ints(await s.read('torn'));
        if(!flags.some(Boolean)) return;
        const x=await s.read('x');
        this.copies=[];
        const used=new Int32Array(4);
        const springs=ints(s.data.springs);
        for(let i=0;i<this.count && s.n+this.copies.length<s.m[1];++i) {
            if(!(flags[i>>5]&(1<<(i&31)))) continue;
            const a=springs[4*i],b=springs[4*i+1],k=this.phase[a]&3;
            if(used[k]>=(this.balloons?1:4)) continue;
            if(this.split(x,a,b,this.random()>.5?a:b)) {
                ++used[k];
                if(this.balloons) limit[k]=1.75;
            }
        }
        if(!this.copies.length) return;
        await this.commit(pick);
    }
    incident(i) {
        const f=this.faces, list=[];
        for(let j=0;j<f.length;j+=4) if(f[j]===i || f[j+1]===i || f[j+2]===i) list.push(j);
        return list;
    }
    clone(i,triangles) {
        if(this.s.n+this.copies.length>=this.s.m[1]) return -1;
        const dst=this.firstFluid+this.copies.length;
        this.copies.push(i);
        for(const t of triangles) for(let j=t;j<t+3;++j) if(this.faces[j]===i) this.faces[j]=dst;
        return dst;
    }
    split(x,a,b,i) {
        const f=this.faces, side=[], adjacent=this.incident(i), neighbors=new Set();
        const dx=x[4*a]-x[4*b],dy=x[4*a+1]-x[4*b+1],dz=x[4*a+2]-x[4*b+2];
        const plane=j=>dx*x[4*j]+dy*x[4*j+1]+dz*x[4*j+2];
        for(const t of adjacent) {
            let sum=0;
            for(let j=t;j<t+3;j++) {
                neighbors.add(f[j]);
                sum+=plane(f[j]);
            }
            if(sum>=3*plane(i)) side.push(t);
        }
        if(!side.length || side.length===adjacent.length) return false;
        const dst=this.clone(i,side);
        for(let k=0;k<3;k++) x[4*dst+k]=x[4*i+k];
        neighbors.add(dst);
        // A vertex shared by disconnected triangle fans must be copied once per fan.
        for(const v of neighbors) {
            const remaining=new Set(this.incident(v));
            let first=true;
            while(remaining.size) {
                const fan=[remaining.values().next().value];
                remaining.delete(fan[0]);
                for(const t of fan) {
                    for(let j=t;j<t+3;j++) {
                        const u=f[j];
                        if(u===v) continue;
                        for(const other of remaining) {
                            if(f[other]===u || f[other+1]===u || f[other+2]===u) {
                                remaining.delete(other);
                                fan.push(other);
                            }
                        }
                    }
                }
                if(!first) {
                    const dup=this.clone(v,fan);
                    if(dup<0) return true;
                    for(let k=0;k<3;k++) x[4*dup+k]=x[4*v+k];
                }
                first=false;
            }
        }
        return true;
    }
    async commit(pick) {
        const {s,firstFluid:start,copies,phase,rest}=this;
        const count=copies.length;
        // Keep all water particles behind the changing solid range.
        for(const [name,width] of [['x',4],['vel',3],['normals',4]]) {
            const v=await s.read(name);
            v.copyWithin((start+count)*width,start*width,s.n*width);
            for(let i=0;i<count;i++) {
                v.copyWithin((start+i)*width,copies[i]*width,(copies[i]+1)*width);
                if(name==='x') v[4*(start+i)+3]=this.balloons?.25:1;
            }
            s.write(name,v);
        }
        phase.copyWithin(start+count,start,s.n);
        rest.copyWithin((start+count)*4,start*4,s.n*4);
        for(let i=0;i<count;i++) {
            phase[start+i]=phase[copies[i]];
            rest.copyWithin(4*(start+i),4*copies[i],4*copies[i]+4);
        }
        if(pick && pick.index>=start) pick.index+=count;
        s.n+=count;
        this.firstFluid+=count;
        if(this.balloons) {
            s.m[6]=this.firstFluid;
            rest.fill(0,this.firstFluid*4);
        }
        s.write('phase',phase);
        s.write('rest',rest);
        this.rebuild();
    }
    rebuild() {
        const {s,faces,rest}=this, d=s.data;
        const springs=d.springs, idx=ints(springs), tri=ints(d.tri), edges=d.edges, other=ints(edges);
        const triStart=ints(d.triStarts), start=ints(d.springStarts);
        triStart.fill(0); start.fill(0);
        const pairs=new Map();
        let count=0;
        function spring(a,b,k) {
            const at=4*count++;
            idx[at]=a;idx[at+1]=b;
            springs[at+2]=Math.hypot(rest[4*a]-rest[4*b],rest[4*a+1]-rest[4*b+1],rest[4*a+2]-rest[4*b+2]);
            springs[at+3]=k;
            start[a+1]++;start[b+1]++;
        }
        const stiffness=this.balloons?1:.8;
        for(let t=0;t<faces.length;t+=4) {
            for(let j=0;j<3;++j) {
                const a=faces[t+j], b=faces[t+(j+1)%3], c=faces[t+(j+2)%3];
                triStart[a+1]++;
                const key=Math.min(a,b)*s.m[1]+Math.max(a,b);
                // Two triangles give one stretch and one bend. Splitting
                // their shared edge replaces the bend with another stretch.
                if(pairs.has(key)) spring(c,pairs.get(key),stiffness);
                else {spring(a,b,stiffness); pairs.set(key,c);}
            }
        }
        if(count!==this.count) throw Error('Cloth constraint count changed');
        for(let i=1;i<start.length;i++) {
            start[i]+=start[i-1];triStart[i]+=triStart[i-1];
        }
        const tc=triStart.slice(),sc=start.slice();
        for(let k=0;k<faces.length;k++) if(k%4!==3) tri[tc[faces[k]]++]=k>>2;
        for(let i=0;i<springs.length;i+=4) {
            for(let k=0;k<2;k++) {
                const base=3*sc[idx[i+k]]++;
                other[base]=idx[i+1-k];
                edges[base+1]=springs[i+2];
                edges[base+2]=springs[i+3];
            }
        }
        for(const key of ['tri','triStarts','faces','springs','edges','springStarts']) s.write(key,d[key]);
        s.write('clothIndex',clothIndices(d));
    }
}
