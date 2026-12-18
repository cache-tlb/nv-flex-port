import {add,sub,mul,cross,dot,unit,forward,rightOf} from './math.js';

export class View {
    constructor(canvas,wake) {
        this.canvas=canvas;
        this.wake=wake;
        this.keys=new Set();
        this.speed=[0,0,0];
        canvas.oncontextmenu=e=>e.preventDefault();
        canvas.onwheel=e=>{
            e.preventDefault();
            if(!this.s) return;
            const distance=this.distance*Math.exp(Math.sign(e.deltaY)*.11);
            this.pos=add(this.pos,mul(this.forward,this.distance-distance));
            this.distance=distance;
            wake();
        };
        canvas.onpointerdown=e=>{
            if(!this.s || this.drag) return;
            canvas.setPointerCapture(e.pointerId);
            this.drag={x:e.clientX,y:e.clientY,id:e.pointerId,button:e.button,pick:e.shiftKey};
            if(e.shiftKey) this.grab(this.drag);
        };
        canvas.onpointermove=e=>{
            const drag=this.drag;
            if(!drag || drag.id!==e.pointerId) return;
            const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
            drag.x=e.clientX;
            drag.y=e.clientY;
            if(drag.pick) {
                if(this.pick) this.pick.target=add(this.pos,mul(this.ray(drag),this.pick.distance));
            } else if(drag.button===1) {
                this.pos=add(this.pos,mul(add(mul(this.right,-dx),mul(this.up,dy)),this.distance*.001));
            } else {
                const previous=this.forward;
                this.yaw-=dx*.005;
                this.pitch=Math.min(1.55,Math.max(-1.55,this.pitch-dy*.005));
                if(drag.button===0) this.pos=add(this.pos,mul(sub(previous,this.forward),this.distance));
            }
            wake();
        };
        canvas.onlostpointercapture=()=>this.release();
        window.addEventListener('blur',()=>{this.keys.clear();this.release();});
    }
    reset(s) {
        this.release();
        this.s=s;
        const {view,lower,upper}=s.data;
        this.pos=Array.from(view.slice(0,3));
        this.yaw=view[3];
        this.pitch=view[4];
        this.distance=Math.max(.1,dot(this.forward,sub(mul(add(lower,upper),.5),this.pos)));
        this.speed.fill(0);
        this.keys.clear();
    }
    get forward() {return forward(this.yaw,this.pitch);}
    get right() {return rightOf(this.forward);}
    get up() {return cross(this.right,this.forward);}
    ray({x,y}) {
        const box=this.canvas.getBoundingClientRect();
        x=2*(x-box.left)-box.width;
        y=box.height-2*(y-box.top);
        return unit(add(this.forward,mul(add(mul(this.right,x),mul(this.up,y)),Math.tan(Math.PI/8)/box.height)));
    }
    async grab(drag) {
        const {s}=this;
        if(!s.n) return;
        const ray=this.ray(drag), start=this.pos;
        const data=await s.read('x',s.n*16);
        if(drag!==this.drag) return;
        let distance=Infinity;
        for(let i=0;i<data.length;i+=4) {
            const delta=sub(data.subarray(i,i+3),start);
            const t=dot(delta,ray);
            if(t<0 || t>=distance || dot(delta,delta)-t*t>(s.p[4]*.8)**2) continue;
            distance=t;
            this.pick={index:i/4,distance,mass:data[i+3],pos:Array.from(data.slice(i,i+3))};
        }
        if(this.pick) this.pick.target=add(start,mul(this.ray(drag),distance));
        this.wake();
    }
    release() {
        if(this.pick) {
            this.s.write('x',new Float32Array([this.pick.mass]),this.pick.index*16+12);
            this.pick=null;
        }
        this.drag=null;
    }
    update() {
        const move=(a,b)=>Number(this.keys.has(a))-Number(this.keys.has(b));
        const axes=[move('d','a'),move('q','z'),move('w','s')];
        let changed=false;
        for(const [i,axis] of [this.right,this.up,this.forward].entries()) {
            this.speed[i]=.9*this.speed[i]+.1*axes[i]*this.s.data.view[5];
            if(Math.abs(this.speed[i])<.00001) this.speed[i]=0;
            if(!this.speed[i]) continue;
            this.pos=add(this.pos,mul(axis,this.speed[i]));
            changed=true;
        }
        return changed;
    }
    applyPick() {
        const p=this.pick;
        if(!p) return;
        const delta=mul(sub(p.target,p.pos),.8);
        p.pos=add(p.pos,delta);
        this.s.write('x',new Float32Array([...p.pos,0]),p.index*16);
        this.s.write('vel',new Float32Array(mul(delta,1/this.s.dt)),p.index*12);
    }
}
