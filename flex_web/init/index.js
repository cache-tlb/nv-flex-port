import {Builder} from './builder.js';
import {soft} from './soft.js';
import {shapes} from './shapes.js';
import {potpourri,environment,flag,clothLayers,sphereCloth,pasta,level} from './environment.js';
import {inflatables,tearing,balloons} from './membranes.js';
import {debris} from './debris.js';
import {fluids} from './fluids.js';
import {rigid} from './rigid.js';
import {parachutes,coupled} from './coupling.js';

// Keep the order of scene registration in demo/main.cpp.
const scenes=[
    potpourri,...Array(11).fill(soft),...shapes,
    s=>environment(s,6,6,40,16),s=>environment(s,16,32,10,3),
    flag,inflatables,clothLayers,sphereCloth,tearing,pasta,
    level,level,level,level,debris,
    ...fluids,...rigid,parachutes,balloons,...coupled
];

export async function createScene(id) {
    if(!scenes[id]) throw Error('Unknown scene '+id);
    const scene=new Builder(id);
    await scenes[id](scene);
    return scene.finish();
}
