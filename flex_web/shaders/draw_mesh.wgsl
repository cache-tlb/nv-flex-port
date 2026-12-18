struct ObjectData {
    pos:vec4f, rot:vec4f, scale:vec4f, color:vec4f
}
@group(1) @binding(0) var<storage,read> objects:array<ObjectData>;
@group(1) @binding(1) var<storage,read> rotation:array<vec4f>;
@group(1) @binding(2) var<storage,read> center:array<f32>;
struct Varying {
    @builtin(position) clipPos:vec4f,
    @location(0) pos:vec3f,
    @location(1) normal:vec3f,
    @location(2) color:vec3f,
    @location(3) @interpolate(flat) kind:i32,
    @location(4) coord:vec3f
}
override lightPass:bool=false;
fn output(p:vec3f,n:vec3f,c:vec3f,kind:i32,v:vec3f)->Varying {
    var view=r.camera;
    if(lightPass) {view=r.light;}
    return Varying(clip(view,eye(view,p)),p,n,c,kind,v);
}
@vertex fn mesh(@builtin(instance_index) i:u32, @location(0) v:vec3f,
                @location(1) n:vec3f, @location(2) color:vec4f)->Varying {
    let obj=objects[i];
    var pos=obj.pos.xyz; var q=obj.rot;
    let id=i32(obj.scale.w);
    if(id>=0) {
        q=rotation[id];
        pos=vec3f(center[3*id],center[3*id+1],center[3*id+2])-rotate(q,pos);
    }
    let p=rotate(q,v*obj.scale.xyz)+pos+n*obj.pos.w;
    let normal=rotate(q,n/obj.scale.xyz);
    return output(p,normal,color.rgb*obj.color.rgb,i32(obj.color.w),v);
}

@group(1) @binding(3) var<storage,read> points:array<vec4f>;
@group(1) @binding(4) var<storage,read> links:array<vec4u>;
@vertex fn rope(@builtin(instance_index) i:u32,@builtin(vertex_index) vertex:u32)->Varying {
    let edge=links[i*2u];
    let a=points[edge.y].xyz; let b=points[edge.z].xyz;
    let m1=.5*(b-points[edge.x].xyz); let m2=.5*(points[edge.w].xyz-a);
    let corner=corners[vertex%6u]*.5+.5;
    let t=(f32(vertex/48u)+corner.y)/3.;
    let p1=3.*(b-a)-2.*m1-m2; let p2=2.*(a-b)+m1+m2;
    let axis=normalize(m1+2.*t*p1+3.*t*t*p2);
    let u=normalize(cross(axis,select(vec3f(0,1,0),vec3f(1,0,0),abs(axis.y)>.95)));
    let v=cross(u,axis);
    let angle=(f32((vertex/6u)%8u)+corner.x)*.78539816;
    let n=cos(angle)*u+sin(angle)*v;
    let p=a+t*(m1+t*(p1+t*p2))+n*r.ropeRadius;
    return output(p,n,r.palette[links[2u*i+1u].x%8u].rgb*1.5,0,vec3f(0));
}
fn bump(p:vec2f)->vec2f {return floor(p*.5)+2.*max(fract(p*.5)-.5,vec2f(0));}
@fragment fn lit(in:Varying,@builtin(front_facing) front:bool)->@location(0) vec4f {
    var n=normalize(in.normal);
    let uv=select(in.pos.yx,in.pos.xz,abs(n.y)>.995);
    let fw=max(abs(dpdx(uv)),abs(dpdy(uv)));
    let w=max(max(fw.x,fw.y),.00001);
    let cell=(bump(uv+.5*w)-bump(uv-.5*w))/w;
    var color=in.color;
    if(in.kind==1){
        if(dot(n,r.camera.eye.xyz-in.pos)<=0.) {discard;}
        if(n.y>.995 || abs(n.z)>.995) {
            color*=1.-.25*(cell.x*cell.y+(1.-cell.x)*(1.-cell.y));
        }
    }
    if(in.kind==2) {
        let coord=abs(in.coord);
        if(min(max(coord.x,coord.y),min(max(coord.x,coord.z),max(coord.y,coord.z)))<.985) {discard;}
    }
    if(in.kind>=10) {
        color=1.5*r.palette[in.kind-10+select(0,1,front)].rgb;
        if(!front) {n=-n;}
    }
    let bias=select(.0,.05,in.kind==0);
    let q=lightCoord(in.pos+n*bias);
    let diffuse=dot(r.light.back.xyz,n);
    let ambient=4.*mix(vec3f(.025,.025,.03),vec3f(.045,.0375,.0375),.5+.5*diffuse);
    var vis=1.;
    if(all(q.xy>=vec2f(0)) && all(q.xy<=vec2f(1))) {
        vis=0.;
        for(var k=0;k<12;k++){
            vis+=textureSampleCompareLevel(shadow,compare,q.xy+.002*taps[k],q.z)/12.;
        }
    }
    let litColor=color*(ambient+max(0.,diffuse)*max(.5,vis))*spot(q);
    let fog=mix(r.fog.rgb,litColor,exp(eye(r.camera,in.pos).z*r.fog.w));
    return vec4f(pow(max(fog,vec3f(0)),vec3f(1./2.2)),1);
}
