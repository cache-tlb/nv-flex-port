import {Buffers, group, ints, local, shader} from './gpu.js';

// Storage buffer order follows src/step.cpp. The first group holds the
// substep constants, work count and (only for grid traversal) scene bounds.
const storage = {
    predict:'ids x prev vel phase fields next',
    bounds:'ids x bounds',
    clear:'head',
    grid:'ids x head next',
    neighbors:'ids x head next phase rest counts neighbors',
    collide:'ids x prev shapes geometry contactCount planes motion',
    density:'ids x phase counts neighbors lambda density normals',
    pairs:'ids x prev phase counts neighbors lambda delta',
    springs:'ids x springStarts edges delta',
    rigid:'x clusters local rotation center',
    match:'ids x clusterStarts membership local rotation center delta',
    plastic:'x prev clusters local rotation center',
    rigid_normals:'ids clusterStarts membership rotation rigidNormals normals',
    volume:'x faces balloons',
    cloth:'ids x triStarts tri faces balloons delta',
    project:'ids x prev delta contactCount planes motion shapes',
    velocity:'ids x prev vel contactCount planes motion tmp',
    aero:'ids x tmp triStarts tri faces normals aero',
    curl:'ids x prev counts neighbors curl',
    finalize:'ids x prev counts neighbors aero curl vel',
    triangles:'x faces triNormals',
    smooth:'ids x phase counts neighbors smoothed normals',
    axes:'ids smoothed phase counts neighbors axes0 axes1 axes2',
    emit:'ids x prev curl foam0 foamVel0 foamCount0',
    sample_foam:'foam0 foamCount0 head next x phase vel foamSample',
    advect:'foam0 foamVel0 foamCount0 foamSample foam1 foamVel1 foamCount1',
    skin:'', strain:'x springs phase strainLimit torn', actions:'x vel actions contactCount motion seeds'
};
export async function createSolverPipelines(device) {
    const common = await (await local('shaders/common.wgsl')).text();
    const pipelines = {};
    await Promise.all(Object.keys(storage).map(async name => {
        const module = await shader(device, name, common);
        pipelines[name] = await device.createComputePipelineAsync({
            label:name, layout:'auto', compute:{module, entryPoint:'main'}
        });
    }));
    return pipelines;
}

const inverseMass = new Float32Array([.050431911,.082101561,.126060903,.187245935,
    .272680104,.382551044,.525681615,.718738258,1.018922687,1.534846306,2.489835262]);
function inverseDensity(ratio) {
    if (ratio > Math.fround(.8)) return 1 / Math.max(.1, 10*(1-ratio)**2);
    if (ratio >= Math.fround(.3)) {
        const x = Math.fround(ratio*20)-6, i = Math.min(9, Math.floor(x));
        return inverseMass[i] * Math.pow(inverseMass[i+1]/inverseMass[i], x-i);
    }
    const spacing = Math.max(.15,ratio)*1.02/Math.SQRT2;
    const r = Math.ceil(1/spacing);
    let sum = 0;
    for (let i=-r; i<=r; ++i) for (let j=-r; j<=r; ++j) for (let k=-r; k<=r; ++k) {
        if ((i+j+k)%2 || !(i||j||k)) continue;
        sum += Math.max(0,1-Math.hypot(i,j,k)*spacing)**2;
    }
    return 1/Math.max(sum,.1);
}

export class Solver extends Buffers {
    constructor(device, pipelines, id, data) {
        super(device);
        this.pipelines = pipelines;
        this.id = id;
        this.data = data;
        this.p = data.params;
        this.ip = ints(this.p);
        const m = this.m = ints(data.meta);
        this.n = m[0];
        this.frame = this.ticks = this.emissionClock = this.ping = 0;
        this.dt = data.view[21];
        this.jobs = new Map();
        this.groups = new Map();
        this.constants = new Float32Array(92);
        this.skins = [];
        const cap = m[1], foam = m[2];
        this.allocate('ids', Int32Array.from({length:cap}, (_,i)=>i));
        for (const key of ['x','vel','phase','normals','shapes','geometry','springStarts','edges',
            'triStarts','tri','faces','balloons','clusterStarts','membership','clusters','local',
            'rotation','center','rigidNormals']) {
            let reserve = 0;
            if (id === 35) reserve = ({clusterStarts:4*cap+4, membership:16*cap, clusters:32*cap,
                local:16*cap, rotation:16*cap, center:12*cap})[key] || 0;
            if ((id === 29 || id === 61) && key === 'edges') reserve = data.edges.byteLength + cap*96;
            this.allocate(key, data[key], Math.max(128,reserve));
        }
        this.allocate('rest', data.rest || data.x);
        this.allocate('smoothed', data.x);
        if (m[7]) this.allocate('resetVelocity',data.vel);
        for (const key of ['prev','delta','tmp','aero','curl','lambda','axes0','axes1','axes2'])
            this.allocate(key,null,16*cap);
        for (const key of ['counts','density','next']) this.allocate(key,null,4*cap);
        this.allocate('bounds',null,32,GPUBufferUsage.UNIFORM | GPUBufferUsage.STORAGE);
        this.allocate('fields',null,32);
        this.allocate('actions',null,128);
        this.allocate('seeds',data.seeds);
        this.allocate('neighbors',null,4*cap*m[3]);
        this.allocate('head',null,m[19]*4);
        this.allocate('contactCount',null,8*cap);
        for (const key of ['planes','motion']) this.allocate(key,null,16*cap*m[4]);
        this.allocate('triNormals',null,12*m[17]);
        for (const key of ['foam0','foam1','foamVel0','foamVel1','foamSample'])
            this.allocate(key,null,16*foam);
        this.allocate('foamCount0',null);
        this.allocate('foamCount1',null);
        for (let i=0; data['skin'+i+'I']; i++) {
            const key = 'skin'+i;
            if (!data[key+'V']) continue;
            this.skins.push(key);
            this.allocate(key+'V',data[key+'V']);
            this.allocate(key+'A',data[key+'A']);
            this.allocate(key,null,data[key+'V'].byteLength/2);
        }
    }

    configure(dt, steps) {
        const {m,p,ip,constants:c} = this;
        const h = Math.max(1e-5,p[4]), solid = p[5] || h, fluid = p[6] || solid;
        ints(c).set([m[1],m[3],m[4],m[19]-1,m[15],ip[74],this.id===52?1:0,m[17],m[18],m[2],0,this.ticks]);
        c.set([dt/steps,dt,h,h+Math.max(0,p[40]),solid,fluid,p[39],p[41],
            ...p.subarray(7,18),p[33],...p.subarray(21,27),p[31],p[32],
            ...p.subarray(27,31),p[34],p[35],p[36],p[38],
            ip[37],Math.max(0,p[76]),ip[75],inverseDensity(Math.fround(fluid/h)),
            p[1],p[2],p[3],0,p[18],p[19],p[20],0,...p.subarray(42,74)],12);
        for (let i=0; i<steps; i++) {
            ints(c)[10]=i;
            const key = 'step'+i;
            if (!this.buffers[key]) this.uniform(key,c.byteLength);
            this.write(key,c);
        }
    }

    dispatch(pass, name, count=this.n, workgroups=Math.ceil(count/128), key=name, bindings=null, flag=0) {
        if (!count) return;
        const b = this.buffers, pipeline = this.pipelines[name];
        const job = 'job:'+key;
        if (!b[job]) this.uniform(job,16);
        if (this.jobs.get(key)!==count) {
            this.jobs.set(key,count);
            this.write(job,new Int32Array([count,flag,0,0]));
        }
        const config = 'step'+this.substep;
        const uniforms = job+':'+config;
        if (!this.groups.has(uniforms)) {
            const args = [b[config],b[job]];
            if (name==='grid' || name==='neighbors' || name==='sample_foam') args.push(b.bounds);
            this.groups.set(uniforms,group(this.device,pipeline,0,args));
        }
        const flip = name==='emit' || name==='sample_foam' || name==='advect';
        const resources = key+(flip ? this.ping : '');
        if (!this.groups.has(resources)) {
            const names = bindings || storage[name].split(' ');
            if (flip && this.ping) for (let i=0; i<names.length; i++)
                names[i]=names[i].replace(/^foam(Vel|Count)?([01])$/,(_,kind,k)=>'foam'+(kind||'')+(1-k));
            this.groups.set(resources,group(this.device,pipeline,1,names.map(k=>b[k])));
        }
        pass.setPipeline(pipeline);
        pass.setBindGroup(0,this.groups.get(uniforms));
        pass.setBindGroup(1,this.groups.get(resources));
        pass.dispatchWorkgroups(workgroups);
    }

    encode(encoder, warm=false) {
        const {m,p,ip,n,data,buffers:b} = this;
        const dt = warm ? Math.fround(.0001) : this.dt;
        const steps = warm ? 1 : m[5], iterations = warm ? 4 : Math.max(1,ip[0]);
        const aero = m[17] && (p[21] || p[22]);
        this.configure(dt, steps);
        if (m[2]) encoder.clearBuffer(b['foamCount'+(1-this.ping)]);
        const pass = encoder.beginComputePass({label:'Flex solver'});
        const run = this.dispatch.bind(this,pass);
        this.substep = 0;
        if (this.action && !warm) {
            this.write('actions',this.action);
            run('actions');
            this.action = null;
        }
        for (let step=0; step<steps && n; step++) {
            this.substep = step;
            run('predict');
            run('bounds',n,1);
            run('clear',m[19]);
            run('grid');
            run('neighbors');
            run('collide');
            for (let i=0; i<iterations; ++i) {
                run('density');
                run('pairs');
                if (data.edges && !(warm && this.id===61)) run('springs');
                if (m[16]) {
                    run('rigid',m[16],m[16]);
                    run('match');
                    if (m[14]) run('plastic',m[16],m[16]);
                    if (data.rigidNormals) run('rigid_normals');
                }
                if (m[18] && m[17]) {
                    run('volume',m[18],m[18]);
                    run('cloth');
                }
                run('project');
            }
            run('velocity');
            if (aero) run('aero');
            run('curl');
            if (aero) run('finalize');
            else run('finalize',n,Math.ceil(n/128),'finalizeNoAir',storage.finalize.replace('aero','tmp').split(' '));
        }
        if (m[17]) {
            run('triangles',m[17]);
            if (!aero) run('aero');
        }
        run('density');
        run('smooth');
        run('axes');
        if (m[2]) {
            this.emissionClock += 60*dt;
            if (this.emissionClock>=1) {
                this.emissionClock %= 1;
                run('emit');
            }
            run('sample_foam',m[2]);
            run('advect',m[2]);
            this.ping = 1-this.ping;
        }
        this.skin(pass);
        pass.end();
        if (warm) encoder.copyBufferToBuffer(b.resetVelocity,0,b.vel,0,data.vel.byteLength);
        this.ticks++;
        if (!warm) this.frame++;
    }

    skin(pass) {
        for (const key of this.skins) {
            const count = this.data[key+'V'].byteLength/64;
            this.dispatch(pass,'skin',count,Math.ceil(count/128),key,
                [key+'V','rotation','center','x','rest',key+'A',key],this.data[key+'A'] ? 1 : 0);
        }
    }

    async initialize(progress) {
        if (this.m[7]) {
            for (let i=1; i<=100; ++i) {
                const encoder=this.device.createCommandEncoder();
                this.encode(encoder,true);
                this.device.queue.submit([encoder.finish()]);
                if (i%10===0) {
                    await this.device.queue.onSubmittedWorkDone();
                    progress(i);
                }
            }
        } else {
            this.configure(this.dt,1);
            this.substep=0;
            const encoder=this.device.createCommandEncoder();
            const pass=encoder.beginComputePass();
            this.skin(pass);
            this.dispatch(pass,'axes');
            pass.end();
            this.device.queue.submit([encoder.finish()]);
        }
    }
}
