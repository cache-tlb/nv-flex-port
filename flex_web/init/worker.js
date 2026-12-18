import {createScene} from './index.js';

// Keep sampling and mesh construction off the animation/UI thread.
// Shared mesh buffers (e.g. Triangle Collision) are transferred only once.
self.onmessage=async ({data:id})=>{
    try {
        const scene=await createScene(id);
        const buffers=new Set(Object.values(scene).map(array=>array.buffer));
        self.postMessage(scene,[...buffers]);
    } catch(error) {
        self.postMessage({error:error.message || String(error)});
    }
};
