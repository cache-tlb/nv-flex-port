import {loadScene,local} from './gpu.js';
import {Solver,createSolverPipelines} from './solver.js';
import {Renderer,createRendererPipelines} from './renderer.js';
import {Scene} from './scene.js';
import {View} from './camera.js';

const $=id=>document.getElementById(id);
const canvas=document.querySelector('canvas');
const mobile=matchMedia('(max-width:1050px)');
const categories=new Map([[0,'综合'],[1,'软体与塑性'],[12,'摩擦与碰撞'],[20,'参考系'],
    [23,'布料与绳索'],[31,'复杂几何'],[36,'流体'],[51,'碰撞与力场'],[54,'刚体与颗粒'],[60,'多物理场耦合']]);
const query=new URLSearchParams(location.search);
let device,context,format,compute,graphics,scenes;
let pending=null,busy=false,dirty=true,steps=0,failed=false;
let fpsTime=0,frames=0;
const view=new View(canvas,()=>dirty=true);
const app={paused:false,ready:false,view,solver:null,scene:null,renderer:null,select,pause,step};
window.app=app;

function loading(message) {
    $('loading').hidden=!message;
    $('message').textContent=message;
}
function failure(error) {
    if(failed) return;
    failed=true;
    app.ready=false;
    console.error(error);
    document.querySelector('.spinner').hidden=true;
    loading(error.message || String(error));
    $('status').textContent='已停止';
}

function list() {
    const root=$('scenes'), filter=$('search').value.trim().toLowerCase();
    root.replaceChildren();
    let heading,shown=0;
    for(const {id,name} of scenes) {
        if(categories.has(id)) heading=categories.get(id);
        const number=String(id).padStart(2,'0');
        if(filter && ![name.toLowerCase(),number].some(s=>s.includes(filter))) continue;
        if(heading) {
            const section=document.createElement('h3');
            section.textContent=heading;
            root.append(section);
            heading=null;
        }
        const button=document.createElement('button'), index=document.createElement('span');
        button.id='scene-'+id;
        index.textContent=number;
        button.append(index,name);
        button.classList.toggle('selected',id===(pending??app.solver?.id));
        button.onclick=()=>select(id);
        root.append(button);
        shown++;
    }
    $('total').textContent=shown+' / '+scenes.length;
    if(!shown) root.textContent='没有匹配的场景';
}

function select(id) {
    if(!scenes?.[id] || failed) return;
    view.release();
    view.s=null;
    app.ready=false;
    pending=id;
    if(mobile.matches) $('library').hidden=true;
    document.querySelector('nav .selected')?.classList.remove('selected');
    const node=$('scene-'+id);
    node?.classList.add('selected');
    node?.scrollIntoView({block:'nearest'});
    $('title').textContent=scenes[id].name;
    $('number').textContent=String(id).padStart(2,'0');
    document.title=scenes[id].name+' · FleX WebGPU';
    loading('正在载入 '+scenes[id].name+'…');
}
async function switchScene(id) {
    pending=null;
    await device.queue.onSubmittedWorkDone();
    app.renderer?.destroy();
    app.solver?.destroy();
    const d=await loadScene(id);
    const solver=new Solver(device,compute,id,d);
    const scene=new Scene(solver);
    const renderer=new Renderer(solver,graphics,format);
    Object.assign(app,{solver,renderer,scene});
    await solver.initialize(percent=>loading('预热模拟　'+percent+'%'));
    if(pending!==null || failed) return;
    view.reset(solver);
    if(query.get('emit')==='1') scene.emit=true;
    steps=0;
    pause(query.get('pause')==='1' || !!solver.m[21]);
    configure();
    fpsTime=performance.now();
    frames=0;
    $('fps').textContent='— FPS';
    $('tips').style.opacity=1;
    clearTimeout(app.tipTimeout);
    app.tipTimeout=setTimeout(()=>$('tips').style.opacity=0,5500);
    const url=new URL(location.href);
    url.searchParams.set('scene',id);
    history.replaceState(null,'',url);
    app.ready=true;
    dirty=true;
    loading('');
}
function pause(state) {
    app.paused=state;
    $('play').querySelector('use').setAttribute('href',state?'#start':'#pause');
    $('play').querySelector('span').textContent=state?'播放':'暂停';
    $('status').textContent=state?'暂停':'运行';
    if(state) $('fps').textContent='— FPS';
}
function step() {pause(true);steps++;}

function configure() {
    const {scene,solver:s,renderer}=app, {data:d,m,p,ip,id}=s;
    const panel=$('controls');
    panel.replaceChildren();
    const section=name=>{
        const h=document.createElement('h3');
        h.textContent=name;
        panel.append(h);
    };
    function input(title,target,key,min,max,increment,callback) {
        const row=document.createElement('label'), control=document.createElement('input');
        row.textContent=title;
        if(min===undefined) {
            control.type='checkbox';
            control.checked=!!target[key];
            control.oninput=()=>{target[key]=control.checked;dirty=true;};
        } else {
            const out=document.createElement('output');
            Object.assign(control,{type:'range',min,max,step:increment,value:target[key]});
            out.textContent=Number(target[key].toFixed(4));
            row.append(out);
            control.oninput=()=>{
                target[key]=control.valueAsNumber;
                out.textContent=control.value;
                if(callback) callback();
                dirty=true;
            };
        }
        row.append(control);
        panel.append(row);
    }
    $('emit').checked=scene.emit;
    $('emission').hidden=!(id===35 || (m[1]>m[0] && p[6]>0 && d.emitters.some((v,i)=>i%13===11&&v)));
    $('emit').oninput=()=>scene.emit=$('emit').checked;
    section('场景');
    if(id>=20 && id<=22) {
        input('旋转速度',scene,'speed',0,id===21?20:id===22?10:7,.1);
        input('水平位置',scene,'translation',-2,2,.001);
        if(id!==22) {
            input('线性惯性',scene,'linear',0,1,.001);
            input('角惯性',scene,'angular',0,1,.001);
        }
    }
    if(id===26) {
        const rest=scene.restVolumes??=d.balloons.slice();
        input('内部压力',scene,'pressure',.25,3,.001,()=>{
            for(let i=2;i<rest.length;i+=8) d.balloons[i]=rest[i]*scene.pressure;
            s.write('balloons',d.balloons);
        });
    }
    if(id>=36 && id<=38) input('发射器位置',d.emitters,d.emitters.length-13,-1,1,.001);
    if(ip[74]>=3) input('造浪',scene,'wave');
    input('风力',d.view,17,0,30,.1);
    input('重力 Y',p,2,-25,25,.1);
    section('解算器');
    input('子步',m,5,1,12,1);
    input('迭代次数',ip,0,1,24,1);
    input('松弛系数',p,76,0,Math.max(2,p[76]),.01);
    for(const [name,k,max] of [['动摩擦',7,2],['静摩擦',8,2],['粒子摩擦',9,2],['恢复系数',10,1],['阻尼',17,2]])
        input(name,p,k,0,max,.001);
    if(p[6]) {
        section('流体');
        for(const [name,k,max] of [['附着力',11,5],['内聚力',23,1],['表面张力',24,5],['黏度',25,5],
            ['涡量约束',26,120],['浮力',33,3],['水花阈值',34,200]]) input(name,p,k,0,Math.max(max,p[k]),.001);
    }
    section('渲染');
    for(const [name,i] of [['粒子',8],['流体表面',9],['模型',10],['布料',11],['水花',12],['绳索',13],['表面法线',22]]) {
        if((i===11&&!m[17]) || (i===12&&!m[2]) || (i===13&&!d.ropes)) continue;
        input(name,m,i);
    }
    input('密度着色',renderer,'density');
    if(d.edges) input('弹簧 · 0 关 / 1 拉伸 / 2 系绳',renderer,'springs',0,2,1);
    input('粒子大小',d.view,8,.1,3,.01);
    if(p[6]) {
        input('表面模糊',d.view,9,0,4,.01);
        input('折射强度',d.view,10,0,3,.01);
    }
}

async function tick(now) {
    requestAnimationFrame(tick);
    if(busy || failed) return;
    busy=true;
    try {
        if(pending!==null) await switchScene(pending);
        if(!app.ready) return;
        const {solver:s,renderer,scene}=app;
        const moving=view.update();
        const simulate=!app.paused || steps>0;
        if(!dirty && !moving && !simulate) return;
        dirty=false;
        const scale=Math.min(devicePixelRatio,2,2560/canvas.clientWidth,1600/canvas.clientHeight);
        const w=Math.max(1,Math.round(canvas.clientWidth*scale)),h=Math.max(1,Math.round(canvas.clientHeight*scale));
        if(canvas.width!==w || canvas.height!==h) {canvas.width=w; canvas.height=h;}
        if(simulate) {
            if(steps) steps--;
            view.applyPick();
            await scene.update(view);
        }
        const encoder=device.createCommandEncoder();
        if(simulate) s.encode(encoder);
        renderer.draw(encoder,context.getCurrentTexture().createView(),w,h,view);
        device.queue.submit([encoder.finish()]);
        await device.queue.onSubmittedWorkDone();
        $('particles').textContent=s.n.toLocaleString('en-US')+' 粒子';
        $('frame').textContent='帧 '+s.frame;
        frames++;
        if(now-fpsTime>=500) {
            if(!app.paused) $('fps').textContent=Math.round(frames*1000/(now-fpsTime))+' FPS';
            frames=0;
            fpsTime=now;
        }
    } catch(error) {failure(error);}
    finally {busy=false;}
}

function controls() {
    $('library').hidden=mobile.matches;
    mobile.addEventListener('change',event=>{
        $('library').hidden=event.matches;
        if(event.matches) $('panel').hidden=true;
    });
    $('catalog').onclick=()=>{
        $('library').hidden=!$('library').hidden;
        if(mobile.matches) $('panel').hidden=true;
        if(!$('library').hidden) document.querySelector('nav .selected')?.scrollIntoView({block:'nearest'});
    };
    $('close').onclick=$('settings').onclick=()=>{
        $('panel').hidden=!$('panel').hidden;
        if(mobile.matches) $('library').hidden=true;
    };
    $('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
    $('help').onclick=()=>$('keys').showModal();
    $('play').onclick=()=>pause(!app.paused);
    $('step').onclick=step;
    $('reset').onclick=()=>select(app.solver?.id);
    $('camera').onclick=()=>{if(app.ready) view.reset(app.solver);dirty=true;};
    $('search').oninput=list;
    window.onkeydown=e=>{
        if(e.target===$('search') || $('keys').open || !app.ready || e.ctrlKey || e.metaKey || e.altKey) return;
        const key=e.key.toLowerCase();
        if(e.target.type==='range' && key.startsWith('arrow')) return;
        if(key===' ' || key.startsWith('arrow')) e.preventDefault();
        if(e.repeat && key!=='o') return;
        const id=app.solver.id;
        const toggle=i=>app.solver.m[i]=1-app.solver.m[i];
        const commands={
            p:$('play').onclick, o:step, r:$('reset').onclick, c:$('camera').onclick,
            ' ':()=>{if(!$('emission').hidden) $('emit').click();},
            b:()=>app.scene.bomb=true,
            v:()=>{if(id===35) app.scene.attract=!app.scene.attract; else toggle(8);},
            e:()=>toggle(9), m:()=>toggle(10), i:()=>toggle(12), n:()=>toggle(13), t:()=>toggle(22),
            f:()=>app.renderer.springs=(app.renderer.springs+1)%3,
            g:()=>app.solver.p[2]=app.solver.p[2]?0:-9.8,
            y:()=>app.scene.wave=!app.scene.wave,
            j:()=>{app.scene.windTime=0;app.solver.data.view.set([1.5,.2],17);},
            arrowleft:()=>select((id+scenes.length-1)%scenes.length),
            arrowright:()=>select((id+1)%scenes.length),
            arrowup:()=>select((id+scenes.length-1)%scenes.length),
            arrowdown:()=>select((id+1)%scenes.length), '?':$('help').onclick, h:$('help').onclick
        };
        if(commands[key]) {
            commands[key]();
            if(app.ready && 'vemintfgyj'.includes(key)) {configure();dirty=true;}
        } else view.keys.add(key);
    };
    window.onkeyup=e=>view.keys.delete(e.key.toLowerCase());
    new ResizeObserver(()=>dirty=true).observe(canvas);
}

async function start() {
    if(!navigator.gpu) throw Error('无法使用 WebGPU。请在支持 WebGPU 的浏览器中通过 HTTPS 或 localhost 打开此页，并启用硬件加速。');
    const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
    if(!adapter) throw Error('未找到可用的 WebGPU 设备，请检查显卡驱动和浏览器硬件加速设置。');
    device=await adapter.requestDevice();
    device.addEventListener('uncapturederror',e=>failure(e.error));
    device.lost.then(info=>failure(Error('WebGPU 设备已断开，请重新加载页面。'+info.message)));
    context=canvas.getContext('webgpu');
    format=navigator.gpu.getPreferredCanvasFormat();
    context.configure({device,format,alphaMode:'opaque'});
    [compute,graphics,scenes]=await Promise.all([createSolverPipelines(device),createRendererPipelines(device,format),
        local('scenes/index.json').then(response=>response.json())]);
    controls();
    list();
    select(scenes[Number(query.get('scene'))]?.id??0);
    requestAnimationFrame(tick);
}
start().catch(failure);
