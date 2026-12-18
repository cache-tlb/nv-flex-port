@group(1) @binding(0) var<storage, read> ids: array<i32>;
@group(1) @binding(1) var<storage, read> x: array<vec4f>;
@group(1) @binding(2) var<storage, read> history: array<History>;
@group(1) @binding(3) var<storage, read> shapes: array<Shape>;
@group(1) @binding(4) var<storage, read> data: array<vec4f>;
@group(1) @binding(5) var<storage, read_write> numContacts: array<i32>;
@group(1) @binding(6) var<storage, read_write> planes: array<vec4f>;
@group(1) @binding(7) var<storage, read_write> motion: array<vec4f>;

fn segment(p:vec3f,a:vec3f,b:vec3f)->vec3f {
    let v=b-a;
    return a+v*clamp(dot(p-a,v)/max(sq(v),1e-20),0.,1.);
}
fn closest(p:vec3f,a:vec3f,b:vec3f,c:vec3f,n:vec3f)->vec3f {
    if(dot(cross(b-a,p-a),n)>=0. && dot(cross(c-b,p-b),n)>=0. && dot(cross(a-c,p-c),n)>=0.) {
        return p-dot(p-a,n)*n;
    }
    var u=segment(p,a,b);
    let v=segment(p,b,c); let w=segment(p,c,a);
    if(sq(p-v)<sq(p-u)) { u=v; }
    return select(u,w,sq(p-w)<sq(p-u));
}
// The flattened BVH stores skip offsets in the lower bound, face counts in the upper.
fn mesh(p:vec3f,start:vec3f,scale:vec3f,off:i32,count:i32)->vec4f {
    var best=s.collision+s.margin+1e-6;
    var hitTime=2.;
    let pathLo=min(p,start)-best; let pathHi=max(p,start)+best;
    var normal=vec3f(0);
    var j=off;
    while(j<off+count) {
        let a=data[j]; let b=data[j+1];
        let lo=a.xyz*scale; let hi=b.xyz*scale;
        if(any(pathHi<min(lo,hi)) || any(pathLo>max(lo,hi))) {
            j+=i32(a.w); continue;
        }
        j+=2;
        for(var f=0;f<i32(b.w);f++) {
            let u=data[j].xyz*scale; let v=data[j+1].xyz*scale; let w=data[j+2].xyz*scale;
            j+=3;
            let n=unit(cross(v-u,w-u));
            if(sq(n)<0.5) { continue; }
            let d0=dot(start-u,n); let d1=dot(p-u,n);
            if(d0*d1<=0. && abs(d0-d1)>1e-7) {
                let t=d0/(d0-d1);
                let point=mix(start,p,t);
                if(t<hitTime && sq(closest(point,u,v,w,n)-point)<1e-10) {
                    hitTime=t; normal=select(n,-n,d0<0.); best=-abs(d1);
                }
            }
            if(hitTime<=1.) { continue; }
            let r=p-closest(p,u,v,w,n);
            if(sq(r)<best*best) {
                best=length(r); normal=select(r/best,n,best<1e-7);
            }
        }
    }
    return vec4f(normal,best);
}
fn field(off:i32,dim:vec3i,uvw:vec3f)->f32 {
    let t=clamp(uvw*vec3f(dim)-0.5,vec3f(0),vec3f(dim-1));
    let start=vec3i(t); let f=fract(t);
    var d=0.;
    for(var k=0;k<8;k++) {
        let a=vec3i(k&1,(k>>1)&1,k>>2);
        let b=min(start+a,dim-1);
        let index=(b.z*dim.y+b.y)*dim.x+b.x;
        let w=mix(1.-f,f,vec3f(a));
        d+=w.x*w.y*w.z*data[off+1+index/4][index%4];
    }
    return d;
}
fn distanceTo(shape:Shape,point:vec3f,start:vec3f)->vec4f {
    let kind=shape.info.x&7;
    let off=shape.info.y;
    let g=shape.geo.xyz;
    var n=vec3f(0,1,0); var p=point;
    if(kind<2) {
        if(kind==1) { p.x-=clamp(p.x,-g.y,g.y); }
        if(sq(p)>1e-16) { n=normalize(p); }
        return vec4f(n,length(p)-g.x);
    }
    if(kind==2) {
        let path=p-start;
        if(any(abs(start)>g)) {
            var enter=0.; var leave=1.; var face=-1;
            for(var k=0;k<3;k++) {
                if(abs(path[k])<1e-9) {
                    if(abs(start[k])>g[k]) { leave=-1.; }
                    continue;
                }
                let times=(vec2f(-g[k],g[k])-start[k])/path[k];
                let nearTime=min(times.x,times.y);
                if(nearTime>enter) { enter=nearTime; face=k; }
                leave=min(leave,max(times.x,times.y));
            }
            if(face>=0 && enter<=leave) {
                n=vec3f(0); n[face]=-sign(path[face]);
                return vec4f(n,dot(n,p)-g[face]);
            }
        }
        let q=abs(p)-g;
        let inside=max(q.x,max(q.y,q.z));
        if(inside>0.) { n=unit(sign(p)*max(vec3f(0),q)); }
        else {
            let k=select(select(2,1,q.y==inside),0,q.x==inside);
            n=vec3f(0); n[k]=select(1.,-1.,p[k]<0.);
        }
        return vec4f(n,length(max(q,vec3f(0)))+min(inside,0.));
    }
    if(kind==3) {
        var d=-1e20;
        for(var j=0;j<shape.info.z;j++) {
            let a=data[off+j]; let v=a.xyz/g;
            let plane=(dot(v,p)+a.w)/max(length(v),1e-10);
            if(plane>d) { d=plane; n=unit(v); }
        }
        return vec4f(n,d);
    }
    if(kind==4) { return mesh(p,start,g,off,shape.info.z); }
    let uvw=p/g.x;
    if(any(uvw<vec3f(0)) || any(uvw>vec3f(1))) { return vec4f(n,1e10); }
    let dim=vec3i(data[off].xyz);
    let d=field(off,dim,uvw)*g.x;
    if(d<=s.collision+s.margin) {
        for(var k=0;k<3;k++) {
            var e=vec3f(0); e[k]=1./f32(dim[k]);
            n[k]=(field(off,dim,uvw+e)-field(off,dim,uvw-e))*f32(dim[k]);
        }
        n=unit(n);
    }
    return vec4f(n,d);
}
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let tid=i32(gid.x);
    if(tid>=job.x || s.capacity<1) { return; }
    let i=ids[tid];
    var count=0; var solid=0;
    let p=x[i].xyz;
    let t=min(1.,f32(s.stepIndex+1)*s.dt/s.frameTime);
    for(var k=-s.planeCount;k<s.shapeCount && count<s.maxContacts;k++) {
        var plane:vec4f; var velocity:vec4f;
        var trigger=false;
        if(k<0) {
            plane=s.worldPlanes[-k-1];
            if(dot(plane,vec4f(p,1))>s.collision+s.margin) { continue; }
            velocity=vec4f(0.,0.,0.,f32(k));
        } else {
            let shape=shapes[k];
            if((history[i].phase&shape.info.x&0x7f000000)==0) { continue; }
            let q0=shape.oldRot;
            let q1=select(shape.rot,-shape.rot,dot(q0,shape.rot)<0.);
            let q=normalize(mix(q0,q1,t));
            let origin=mix(shape.oldPos.xyz,shape.pos.xyz,t);
            let local=inverseQ(q,p-origin);
            let last=max(0.,t-s.dt/s.frameTime);
            let old=normalize(mix(q0,q1,last));
            let start=inverseQ(old,history[i].position-mix(shape.oldPos.xyz,shape.pos.xyz,last));
            let hit=distanceTo(shape,local,start);
            if(hit.w>s.collision+s.margin) { continue; }
            let n=rotateQ(q,hit.xyz);
            plane=vec4f(n,hit.w-dot(p,n));
            let r=local-hit.xyz*hit.w;
            velocity=vec4f((shape.pos.xyz-shape.oldPos.xyz+rotateQ(q1,r)-rotateQ(q0,r))/s.frameTime,f32(k));
            trigger=(shape.info.x&16)!=0;
        }
        let base=i*s.maxContacts;
        var dst=base+count; count++;
        if(!trigger) {
            if(dst!=base+solid) { planes[dst]=planes[base+solid]; motion[dst]=motion[base+solid]; }
            dst=base+solid; solid++;
        }
        planes[dst]=plane; motion[dst]=velocity;
    }
    numContacts[i]=count; numContacts[s.capacity+i]=solid;
}
