export const ints = a => new Int32Array(a.buffer, a.byteOffset, a.length);

export async function local(file) {
    const response = await fetch(new URL(file, import.meta.url));
    if (!response.ok) throw Error(file + ' · HTTP ' + response.status);
    return response;
}

export async function loadScene(id) {
    const worker = new Worker(new URL('./init/worker.js', import.meta.url), {type:'module'});
    try {
        return await new Promise((resolve, reject) => {
            worker.onmessage = ({data}) => data.error ? reject(Error(data.error)) : resolve(data);
            worker.onerror = e => reject(Error(e.message || 'Failed to initialize scene ' + id));
            worker.onmessageerror = () => reject(Error('Invalid scene buffers'));
            worker.postMessage(id);
        });
    } finally {
        worker.terminate();
    }
}

export async function shader(device, name, prefix = '') {
    const text = await (await local('shaders/' + name + '.wgsl')).text();
    const module = device.createShaderModule({label:name, code:prefix + '\n' + text});
    const {messages} = await module.getCompilationInfo();
    for (const m of messages)
        if (m.type === 'error') throw Error(name + '.wgsl (' + m.lineNum + ') ' + m.message);
    return module;
}

export function group(device, pipeline, index, resources) {
    return device.createBindGroup({
        layout:pipeline.getBindGroupLayout(index),
        entries:resources.map((resource, binding) => ({
            binding, resource:resource instanceof GPUBuffer ? {buffer:resource} : resource
        }))
    });
}

// One arena per scene. All its buffers, including transient solver storage,
// are released together when the user switches scenes.
export class Buffers {
    constructor(device) {
        this.device = device;
        this.buffers = Object.create(null);
    }
    allocate(key, data, size = 0, usage = GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.INDEX) {
        const buffer = this.device.createBuffer({
            label:key, size:Math.max(size, data?.byteLength || 0, 16),
            usage:usage | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
        });
        if (data?.byteLength) this.device.queue.writeBuffer(buffer, 0, data);
        this.buffers[key] = buffer;
        return buffer;
    }
    uniform(name, size) {
        return this.allocate(name, null, size, GPUBufferUsage.UNIFORM);
    }
    write(name, data, offset = 0) {
        this.device.queue.writeBuffer(this.buffers[name], offset, data);
    }
    async read(name, bytes = this.buffers[name].size) {
        const dst = this.device.createBuffer({size:bytes, usage:GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST});
        try {
            const encoder = this.device.createCommandEncoder();
            encoder.copyBufferToBuffer(this.buffers[name], 0, dst, 0, bytes);
            this.device.queue.submit([encoder.finish()]);
            await dst.mapAsync(GPUMapMode.READ);
            return new Float32Array(dst.getMappedRange().slice(0));
        } finally { dst.destroy(); }
    }
    destroy() {
        for (const b of Object.values(this.buffers)) b.destroy();
    }
}
