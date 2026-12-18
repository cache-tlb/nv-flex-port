export const add = (a,b) => [a[0]+b[0],a[1]+b[1],a[2]+b[2]];
export const sub = (a,b) => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
export const mul = (a,k) => [a[0]*k,a[1]*k,a[2]*k];
export const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export const unit = a => mul(a,1/(Math.hypot(...a)||1));
export const rotate = (q,v) => add(v,mul(cross(q,add(cross(q,v),mul(v,q[3]))),2));
export const spin = angle => [0,Math.sin(angle/2),0,Math.cos(angle/2)];
export const forward = (yaw,pitch) => [-Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),-Math.cos(yaw)*Math.cos(pitch)];
export const rightOf = dir => unit(cross(dir,[0,1,0]));

export function camera(pos,back,fov,aspect,near,far) {
    const right=unit(cross([0,1,0],back)), up=cross(back,right);
    const scale=1/Math.tan(.5*fov);
    return [...pos,0,...right,0,...up,0,...back,0,scale/aspect,scale,near,far];
}

export function lightCamera(data) {
    const lo=[-2,0,-2].map((v,i)=>Math.min(v,data.lower[i]));
    const hi=[2,2,2].map((v,i)=>Math.max(v,data.upper[i]));
    const dir=unit([5,15,7.5]), distance=data.view[16];
    const pos=add(mul(add(lo,hi),.5),mul(dir,Math.hypot(...sub(hi,lo))*distance));
    return camera(pos,dir,Math.min(65*Math.PI/180,Math.max(25*Math.PI/180,2*Math.atan(.5/distance))),1,1,1000);
}
