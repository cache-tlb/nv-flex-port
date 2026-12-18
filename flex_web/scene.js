import {ints} from './gpu.js';
import {add,mul,sub,cross,unit,spin,rotate,rightOf,forward} from './math.js';
import {Tearing} from './tearing.js';

// Only the parity of the Perlin permutation enters the 1-D wind gradient.
const signs='1011011111010111001010011010100010010010001111101110110100101001'+
    '0110101010011110011001011010001011111001100101010010001000101010'+
    '0100011001001010101110010100110110000010111111011011100011000100'+
    '0010100100001101111110111001110100001101100000110011001101001100';
function noise(x,octaves) {
    let amplitude=1, value=0;
    for(let k=0;k<octaves;k++,x*=2,amplitude*=.25) {
        const i=Math.floor(x), d=x-i;
        const a=signs[i&255]==='1'?-d:d;
        const b=signs[(i+1)&255]==='1'?1-d:d-1;
        value+=amplitude*(a+d*d*d*(10+d*(6*d-15))*(b-a));
    }
    return value;
}
const f=Math.fround;

export class Scene {
    constructor(solver) {
        const {m,id,data:d,p}=solver;
        this.s=solver;
        this.emit=!!m[20];
        this.wave=false;
        this.wall=p[53];
        this.time=this.windTime=this.waveTime=this.angle=this.speed=this.omega=this.velocity=0;
        this.translation=d.shapes?.[0]||0;
        this.linear=.25;
        this.angular=id===21?.25:.75;
        this.pressure=1;
        this.seeds=d.seeds && ints(d.seeds);
        if(id===35) solver.debris=[];
        if(id===29 || id===61) this.cloth=new Tearing(solver,()=>this.random());
    }
    next() {
        const [a,b]=this.seeds;
        this.seeds[0]=b^((a<<5)|(a>>>27))^Math.imul(a,b);
        this.seeds[1]=this.seeds[0]^((b<<12)|(b>>>20));
        return this.seeds[0]>>>0;
    }
    random() {return f(this.next()/4294967296);}
    emitParticles(view) {
        const s=this.s,{m,p,data:d}=s, emit=d.emitters;
        const dir=forward(view.yaw+Math.PI/12,view.pitch), right=rightOf(dir);
        emit.set(add(add(view.pos,dir),add([0,.2,0],mul(right,.65))));
        emit.set(unit(add(dir,[0,.4,0])),3);
        emit.set(right,6);
        if(s.id===35) {
            if(this.emit) this.debris(emit);
            if(this.attract || this.bomb) {
                const center=this.bomb?add(add(emit,mul(emit.subarray(3,6),5)),[0,-5,0]):
                    add(view.pos,mul(forward(view.yaw,view.pitch),5));
                s.action=new Float32Array([35,this.bomb?10:-1.5,0,0,...center,0]);
                this.bomb=false;
            }
            return;
        }
        if(!this.emit || s.n>=m[1] || !p[6]) return;
        const first=s.n, radius=p[6];
        for(let offset=view.speed[2]>=.025?13:0;offset<emit.length;offset+=13) {
            const e=emit.subarray(offset,offset+13);
            if(!e[11]) continue;
            const dir=e.subarray(3,6), right=e.subarray(6,9), up=unit(cross(dir,right));
            const exact=f(f(f(e[9]/radius)*s.dt)+e[12]);
            const layers=Math.floor(exact), w=e[10], half=w>>1;
            e[12]=exact-layers;
            for(let k=0;k<layers && s.n<m[1];k++) for(let i=0;i<w*w && s.n<m[1];i++) {
                const x=i%w-half,y=Math.floor(i/w)-half;
                if(x*x+y*y>half*half) continue;
                const idx=s.n++;
                for(let j=0;j<3;j++) {
                    const delta=f(radius*f(f(right[j]*x)+f(up[j]*y)));
                    d.x[4*idx+j]=e[j]+f(delta+f(f(k*dir[j])*radius));
                    d.vel[3*idx+j]=dir[j]*e[9];
                }
                d.x[4*idx+3]=1;
            }
        }
        if(s.n===first) return;
        s.write('x',d.x.subarray(4*first,4*s.n),16*first);
        s.write('vel',d.vel.subarray(3*first,3*s.n),12*first);
        s.write('phase',new Int32Array(s.n-first).fill(0x7f500000),4*first);
    }
    debris(e) {
        const s=this.s,{data:d,n,m}=s;
        const key='debris'+this.next()%8;
        const x=d[key+'X'], count=x.length/4;
        if(n+count>m[1]) return;
        const group=m[16]++;
        s.debris.push(key);
        const sphere=()=>{
            const z=1-2*this.random(), r=Math.sqrt(1-z*z), a=this.random()*2*Math.PI;
            return [r*Math.cos(a),r*Math.sin(a),z];
        };
        const angle=Math.PI*this.random(),q=[...mul(sphere(),Math.sin(angle)),Math.cos(angle)];
        // Match the argument evaluation order of the Windows x64 demo.
        const dy=.4*this.random()-.2;
        const pos=add(e,[.4*this.random()-.2,dy,0]);
        const omega=mul(sphere(),this.random()*Math.PI*2), v=mul(e.subarray(3,6),15);
        const rest=new Float32Array(count*4),link=new Float32Array(count*4);
        const cluster=new Float32Array(8);
        ints(cluster).set([n,count]); cluster[2]=1;
        for(let j=0;j<count;j++) {
            const local=sub(x.subarray(4*j),d[key+'C']);
            d.x.set([...add(pos,rotate(q,local)),1],4*(n+j));
            d.vel.set(add(v,cross(omega,local)),3*(n+j));
            rest.set(local,4*j);
            ints(rest)[4*j+3]=n+j;
            ints(link).set([group,n+j],4*j);
            link[4*j+2]=1;
        }
        s.n+=count;
        s.write('x',d.x.subarray(4*n,4*s.n),16*n);
        s.write('vel',d.vel.subarray(3*n,3*s.n),12*n);
        s.write('phase',new Int32Array(count).fill(0x7f000000|group),4*n);
        s.write('rotation',new Float32Array(q),16*group);
        s.write('center',new Float32Array(pos),12*group);
        s.write('local',rest,16*n);
        s.write('clusters',cluster,32*group);
        s.write('membership',link,16*n);
        s.write('clusterStarts',Int32Array.from({length:count+1},(_,j)=>n+j),4*n);
    }
    move() {
        const s=this.s,{data:d,id,dt}=s, t=d.shapes;
        t.copyWithin(8,0,8);
        if(id>=20 && id<=22) {
            const da=this.speed*dt;
            this.angle+=da;
            t[0]=this.translation;
            t.set(spin(this.angle),4);
            if(id!==22) {
                const velocity=(t[0]-t[8])/dt, omega=2*Math.sin(.5*da)/dt;
                s.action=new Float32Array([id,this.linear,this.angular,0,...t.subarray(8,12),...t.subarray(0,4),
                    (velocity-this.velocity)/dt,0,0,0, 0,omega,0,0, 0,(omega-this.omega)/dt,0,0,...spin(da)]);
                this.velocity=velocity;
                this.omega=omega;
            }
        } else {
            const angle=1-Math.cos(Math.max(0,this.time-1));
            t[0]=id===28?0:angle;
            t.set(spin(id===28?angle*Math.PI:angle),4);
        }
        s.write('shapes',t);
    }
    update(view) {
        const s=this.s,{p,data:d,id,frame,m,dt}=s;
        this.emitParticles(view);
        this.time=f(this.time+dt);
        this.windTime=f(this.windTime+dt);
        const wind=d.view[17]*noise(f(this.windTime*d.view[18]),10);
        p.set([3*wind,15*Math.abs(wind),0],18);
        if(this.wave) {
            this.waveTime=f(this.waveTime+dt);
            p[53]=this.wall+.5*(1-Math.cos(this.waveTime*d.view[19]))*d.view[20];
        }
        if((id>=13 && id<=16) || (id>=20 && id<=22) || id===28) this.move();
        if(id===25) {
            const n=d.view[17]*Math.abs(noise(this.windTime*.05,2));
            p.set([3*n,1.5*n,0],18);
        }
        if(id===29) p.set([.1,.1,-.2],18);
        if(id===42 && frame>=130 && frame<=230) {
            const stiffness=1-(frame-130)/100;
            for(let i=2;i<d.membership.length;i+=4) d.membership[i]=stiffness;
            for(let i=2;i<d.clusters.length;i+=8) d.clusters[i]=stiffness;
            s.write('membership',d.membership);
            s.write('clusters',d.clusters);
            p[23]=.05*(1-stiffness);
        }
        if(id>=43 && id<=45 && frame===300) p[2]=-9.8;
        if(id===51 && frame) s.action=new Float32Array([51,0,0,0]);
        if(id===52) {
            const t=frame*dt;
            s.write('fields',new Float32Array([Math.sin(t),.5,0,.5*Math.sin(1.5*t)+.5,-30,0,1,0]));
        }
        if(id===59 && frame===180) s.action=new Float32Array([59,m[6],0,0]);
        if(id===61) p[5]=p[4];
        if(this.cloth) return this.cloth.update(view.pick);
    }
}
