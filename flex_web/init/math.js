// Float operations for scene construction use the same intermediate precision
// as the native demo. Small rounding changes can cross voxel or cluster edges.
export const f=Math.fround, pi=f(Math.PI), tau=f(2*Math.PI), dt=f(1/60);
export const zero=[0,0,0], up=[0,1,0], identity=[0,0,0,1];
export const vec=v=>typeof v==='number'?[f(v),f(v),f(v)]:Array.from(v,f);
export const add=(a,b)=>[f(a[0]+b[0]),f(a[1]+b[1]),f(a[2]+b[2])];
export const sub=(a,b)=>[f(a[0]-b[0]),f(a[1]-b[1]),f(a[2]-b[2])];
export const mul=(a,k)=>[f(a[0]*k),f(a[1]*k),f(a[2]*k)];
export const times=(a,b)=>[f(a[0]*b[0]),f(a[1]*b[1]),f(a[2]*b[2])];
export const dot=(a,b)=>f(f(f(a[0]*b[0])+f(a[1]*b[1]))+f(a[2]*b[2]));
export const cross=(a,b)=>[f(f(a[1]*b[2])-f(a[2]*b[1])),f(f(a[2]*b[0])-f(a[0]*b[2])),f(f(a[0]*b[1])-f(a[1]*b[0]))];
export const len=a=>f(Math.sqrt(dot(a,a)));
export function unit(v,fallback=zero) {
    const l=len(v);
    return l>0?mul(v,f(1/l)):fallback.slice();
}
export const min=(a,b)=>a.map((x,i)=>Math.min(x,b[i]));
export const max=(a,b)=>a.map((x,i)=>Math.max(x,b[i]));
export const at=(v,i,stride=3)=>[v[i*stride],v[i*stride+1],v[i*stride+2]];
export function bounds(p,stride=3) {
    const lo=vec(Infinity),hi=vec(-Infinity);
    for(let i=0;i<p.length;i+=stride) for(let j=0;j<3;j++){
        lo[j]=Math.min(lo[j],p[i+j]);
        hi[j]=Math.max(hi[j],p[i+j]);
    }
    return [lo,hi];
}
export function quat(axis,angle) {
    const half=f(angle*.5);
    return [...mul(unit(axis),f(Math.sin(half))),f(Math.cos(half))];
}
export function rotate(v,q) {
    const w=q[3];
    return add(add(mul(v,f(f(2*w*w)-1)),mul(cross(q,v),2*w)),mul(q,2*dot(q,v)));
}
export function rotateY(v,a) {
    const c=f(Math.cos(f(a))),s=f(Math.sin(f(a)));
    return [f(f(c*v[0])+f(s*v[2])),v[1],f(f(c*v[2])-f(s*v[0]))];
}
export const asInt=a=>new Int32Array(a.buffer,a.byteOffset,a.length);
export const F=values=>new Float32Array(values);
export const I=values=>new Float32Array(new Int32Array(values).buffer);
export class Random {
    constructor() {
        this.a=315645664;
        this.b=this.a^0x13ab45fe;
    }
    next() {
        const {a,b}=this;
        this.a=b^((a<<5)|(a>>>27))^Math.imul(a,b);
        this.b=this.a^((b<<12)|(b>>>20));
        return this.a>>>0;
    }
    range(lo=0,hi=1) {
        const t=f(this.next()/4294967296);
        return f(f(f(1-t)*f(lo))+f(t*f(hi)));
    }
    direction() {
        const phi=this.range(0,tau), theta=this.range(0,tau),s=f(Math.sin(phi));
        return [f(f(Math.cos(theta))*s),f(Math.cos(phi)),f(f(Math.sin(theta))*s)];
    }
    sphere() {
        const z=f(1-2*this.range()),r=f(Math.sqrt(Math.max(0,1-f(z*z)))),a=this.range(0,tau);
        return [f(r*f(Math.cos(a))),f(r*f(Math.sin(a))),z];
    }
}
