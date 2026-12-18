import {group, ints, local, shader} from './gpu.js';
import {Geometry} from './geometry.js';
import {camera, forward, lightCamera, mul} from './math.js';

export async function createRendererPipelines(device,format) {
    const common=await (await local('shaders/draw_common.wgsl')).text();
    const [mesh,particles,surface,filter,water,debug]=await Promise.all(
        ['mesh','particles','surface','filter','water','debug'].map(n=>shader(device,'draw_'+n,common)));
    const pipelines={};
    const tasks=[];
    function render(name,module,vs,fs,buffers=[],constants={}) {
        const target={format};
        if(fs==='foam') target.blend={
            color:{srcFactor:'one',dstFactor:'one-minus-src-alpha'},
            alpha:{srcFactor:'zero',dstFactor:'one'}
        };
        const desc={
            label:name, layout:'auto', vertex:{module,entryPoint:vs,buffers,constants},
            depthStencil:{format:'depth32float',depthWriteEnabled:fs!=='foam',depthCompare:fs==='composite'?'always':'less'}
        };
        if(fs==='line') desc.primitive={topology:'line-list'};
        // The light and thickness passes see both sides. The main view
        // culls closed surfaces, including the inverted moving torus.
        if(name==='mesh' || name==='skin') desc.primitive={cullMode:'back'};
        if(fs) desc.fragment={module,entryPoint:fs,targets:fs==='castDepth'?[]:[target]};
        tasks.push(device.createRenderPipelineAsync(desc).then(p=>pipelines[name]=p));
    }
    for (const [key,stride] of [['mesh',12],['skin',32],['cloth',16]]) {
        const layout=[0,1,2].map(i=>({
            arrayStride:i===2?16:stride, attributes:[{shaderLocation:i,
                offset:key==='skin'&&i===1?16:0,format:i===2?'float32x4':'float32x3'}]
        }));
        render(key,mesh,'mesh','lit',layout);
        render(key+'Light',mesh,'mesh',null,layout,{lightPass:true});
        if(key!=='cloth') render(key+'Mask',mesh,'mesh',null,layout);
    }
    render('rope',mesh,'rope','lit');
    render('ropeLight',mesh,'rope',null,[],{lightPass:true});
    render('point',particles,'ball','sphere');
    render('cast',particles,'castBall','castDepth');
    render('spray',particles,'spray','foam');
    render('composite',water,'screen','composite');
    render('spring',debug,'spring','line');
    render('field',debug,'field','line');
    for (const [name,module] of [['splat',surface],['bilateral',filter]]) {
        tasks.push(device.createComputePipelineAsync({label:name,layout:'auto',compute:{module,entryPoint:name}})
            .then(p=>pipelines[name]=p));
    }
    await Promise.all(tasks);
    return pipelines;
}

function resources(device,pipeline,args) {
    return device.createBindGroup({layout:pipeline.getBindGroupLayout(1),
        entries:Object.entries(args).map(([binding,buffer])=>({binding:Number(binding),resource:{buffer}}))});
}

export class Renderer {
    constructor(solver,pipelines,format) {
        this.s=solver;
        this.device=solver.device;
        this.pipelines=pipelines;
        this.format=format;
        this.geometry=new Geometry(solver);
        this.light=lightCamera(solver.data);
        this.info=new Float32Array(100);
        this.springs=0;
        solver.uniform('render',this.info.byteLength);
        this.linear=this.device.createSampler({magFilter:'linear',minFilter:'linear'});
        this.compare=this.device.createSampler({compare:'less-equal',magFilter:'linear',minFilter:'linear'});
        this.targets=[];
        this.cache=new Map();
        this.density=!!solver.m[24];
    }

    resize(width,height) {
        if(width===this.width && height===this.height) return;
        this.width=width;
        this.height=height;
        this.destroy();
        const texture=(name,format='depth32float',size=[width,height])=>{
            const t=this.device.createTexture({label:name,size,format,
                usage:GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING});
            this.targets.push(t);
            return t.createView();
        };
        this.scene=texture('opaque',this.format);
        this.sceneDepth=texture('scene depth');
        this.solid=texture('refraction mask');
        this.depth=texture('final depth');
        this.shadow=texture('shadow',undefined,[2048,2048]);
        for(const key of ['nearest','optical','filtered']) {
            this.s.buffers[key]?.destroy();
            this.s.allocate(key,null,width*height*4,GPUBufferUsage.STORAGE);
        }
    }
    destroy() {
        for(const t of this.targets) t.destroy();
        this.targets=[];
        this.cache.clear();
    }
    bind(pass,key) {
        const pipeline=this.pipelines[key], b=this.s.buffers;
        const id=key==='spray'?key+this.s.ping:key;
        if(!this.cache.has(id)) {
            const lit=['mesh','cloth','skin','point','rope','composite'].includes(key);
            const args=lit?[b.render,this.shadow,this.compare]:[b.render];
            const globals=group(this.device,pipeline,0,args);
            let items;
            switch(key){
                case 'field': items=null;break;
                case 'spring': items=[b.x,b.springStarts,b.edges];break;
                case 'composite': items=[this.scene,this.sceneDepth,this.linear,b.optical,b.filtered];break;
                case 'splat': items=[b.smoothed,b.axes0,b.axes1,b.axes2,b.nearest,b.optical,this.solid];break;
                case 'bilateral': items=[b.nearest,b.filtered];break;
                case 'point': items=[b.x,b.phase,b.density];break;
                case 'cast': items=[b.x];break;
                case 'spray': {
                    const i=this.s.ping;
                    items={0:b['foam'+i],3:b['foamVel'+i],4:b['foamCount'+i]};break;
                }
                case 'rope':case 'ropeLight': items={3:b.x,4:b.links};break;
                default: items=[b.objects,b.rotation,b.center];
            }
            const bindings=!items ? null : Array.isArray(items)?group(this.device,pipeline,1,items):resources(this.device,pipeline,items);
            this.cache.set(id,[globals,bindings]);
        }
        const [globals,bindings]=this.cache.get(id);
        pass.setPipeline(pipeline);
        pass.setBindGroup(0,globals);
        if(bindings) pass.setBindGroup(1,bindings);
    }
    meshes(pass,mode) {
        const {m,id}=this.s;
        let last='';
        for(const item of this.geometry.items) {
            const {mesh,type}=item;
            if(type==='plane' && mode) continue;
            if(type==='skin' && !m[10]) continue;
            if(type==='cloth' && (mode==='Mask' || !(id===61||id===26?m[10]:m[11]))) continue;
            const key=(mesh.skinned?'skin':mesh.cloth?'cloth':'mesh')+mode;
            if(key!==last) this.bind(pass,key);
            last=key;
            pass.setVertexBuffer(0,mesh.p);
            pass.setVertexBuffer(1,mesh.n);
            pass.setVertexBuffer(2,mesh.color);
            pass.setIndexBuffer(mesh.index,'uint32');
            const idForPass=mode==='Mask' && type==='gpuShape'?this.geometry.maskIdentity:item.id;
            pass.drawIndexed(mesh.count,1,mesh.start||0,0,idForPass);
        }
        if(m[13] && this.geometry.links && mode!=='Mask') {
            this.bind(pass,'rope'+mode);
            pass.draw(144,this.geometry.links);
        }
    }
    draw(encoder,target,width,height,view) {
        this.resize(width,height);
        const {s,info,width:w,height:h}=this;
        const {p,m,data:d,buffers:b,n}=s;
        const v=d.view;
        const radius=Math.max(p[5],p[6])*.5*v[8];
        const fluid=m[9]?Math.max(0,n-m[6]):0;
        const spray=m[12] && m[2];
        info.set(camera(view.pos,mul(forward(view.yaw,view.pitch),-1),Math.PI/4,w/h,v[6],v[7]));
        info.set(this.light,20);
        info.set([w,h,radius,v[9],...d.fluidColor,...d.diffuseColor,...d.clearColor,v[15],
            v[10],v[13],v[14],p[4]*.5*v[11]],40);
        ints(info).set([fluid,m[6],m[22],+this.density],60);
        info.set(d.colors,64);
        const t=Math.max(0,s.frame-1)*s.dt;
        info.set([this.springs,Math.sin(t),.5,.5+.5*Math.sin(1.5*t)],96);
        s.write('render',info);
        this.geometry.update();
        const begin=(label,depth,color)=>encoder.beginRenderPass({
            label,depthStencilAttachment:{view:depth,depthLoadOp:'clear',depthClearValue:1,depthStoreOp:'store'},
            colorAttachments:color?[{view:color,loadOp:'clear',clearValue:[...d.clearColor,1],storeOp:'store'}]:[]
        });
        let pass=begin('Shadows',this.shadow);
        this.meshes(pass,'Light');
        const first=m[10]?m[6]:0;
        const shadowCount=m[8]?n-first:fluid;
        if(shadowCount>0) {
            this.bind(pass,'cast');
            pass.draw(6,shadowCount,0,n-shadowCount);
        }
        pass.end();
        pass=begin('Geometry',this.sceneDepth,this.scene);
        this.meshes(pass,'');
        if(s.id===52) {
            this.bind(pass,'field');
            pass.draw(80);
        }
        const foam=()=>{if(spray){this.bind(pass,'spray');pass.draw(6,spray);}};
        foam();
        const points=m[8]?(m[9]?m[6]:n-first):0;
        if(points>0) {
            this.bind(pass,'point');
            pass.draw(6,points,0,m[9]?0:first);
        }
        pass.end();
        if(fluid) {
            pass=begin('Refraction depth',this.solid);
            this.meshes(pass,'Mask');
            pass.end();
            encoder.clearBuffer(b.nearest);
            encoder.clearBuffer(b.optical);
            pass=encoder.beginComputePass({label:'Surface reconstruction'});
            this.bind(pass,'splat');
            pass.dispatchWorkgroups(Math.min(32768,fluid),Math.ceil(fluid/32768));
            this.bind(pass,'bilateral');
            pass.dispatchWorkgroups(Math.ceil(w/16),Math.ceil(h/16));
            pass.end();
        }
        pass=begin('Water and spray',this.depth,target);
        this.bind(pass,'composite');
        pass.draw(3);
        if(m[9]) foam();
        if(this.springs && d.edges) {
            this.bind(pass,'spring');
            pass.draw(2,d.edges.length/3);
        }
        pass.end();
    }
}
