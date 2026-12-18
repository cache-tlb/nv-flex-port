import {f,vec,add,sub,cross,at,unit,F} from './math.js';

// The demo pads each side by two samples, then shifts the lattice to
// distribute leftover space equally on both sides of the shape.
export function lattice(mesh,spacing) {
    const [lo,hi]=mesh.bounds(),edges=sub(hi,lo);
    const eps=f(spacing*f(1-1e-4));
    const counts=edges.map(e=>spacing>e?1:Math.trunc(f(e/eps)));
    const n=Math.max(...counts)+4;
    const offset=edges.map((e,i)=>f(.5*f(spacing-f(e-f((counts[i]-1)*spacing)))));
    const lower=sub(sub(lo,vec(2*spacing)),offset);
    const upper=add(hi,vec(2*spacing));
    const voxels=voxelize(mesh,n,lower,add(lower,vec(n*spacing)));
    return {n,lower,upper,voxels,maxEdge:Math.max(...edges)};
}

// Trace the +Z rays of core/voxelize.cpp. Bin triangles by projected
// bounds so a ray only tests faces that can actually intersect its column.
export function voxelize(mesh,n,lo,hi) {
    const {p,i}=mesh;
    const ext=sub(hi,lo),delta=ext.map(v=>f(v/n)),eps=f(f(.00001)*ext[2]);
    const columns=Array.from({length:n*n},()=>[]);
    const cells=new Uint8Array(n*n*n);
    for(let k=0;k<i.length;k+=3) {
        const a=at(p,i[k]),b=at(p,i[k+1]),c=at(p,i[k+2]);
        const ab=sub(b,a),ac=sub(c,a),normal=cross(ab,ac);
        if(!normal[2]) continue;
        const low=[],high=[];
        for(let d=0;d<2;d++) {
            low[d]=Math.max(0,Math.floor((Math.min(a[d],b[d],c[d])-lo[d])/delta[d]-.50001));
            high[d]=Math.min(n-1,Math.floor((Math.max(a[d],b[d],c[d])-lo[d])/delta[d]-.49999));
        }
        const inv=f(-1/normal[2]);
        for(let x=low[0];x<=high[0];x++) for(let y=low[1];y<=high[1];y++) {
            const px=f(f(lo[0]+f(f(x*delta[0])+delta[0]*.5))-a[0]);
            const py=f(f(lo[1]+f(f(y*delta[1])+delta[1]*.5))-a[1]);
            const v=f(f(f(ac[0]*py)-f(ac[1]*px))*inv);
            const w=f(f(f(ab[1]*px)-f(ab[0]*py))*inv);
            if(v<0 || v>1 || w<0 || f(v+w)>1) continue;
            columns[y*n+x].push({xy:f(f(px*normal[0])+f(py*normal[1])),nz:normal[2],z:a[2],inv});
        }
    }
    for(let column=0;column<columns.length;column++) {
        let start=lo[2],inside=false;
        const hits=columns[column];
        for(let k=0;k<hits.length;k++) {
            let t=Infinity;
            for(const hit of hits) {
                const d=f(f(hit.xy+f(f(start-hit.z)*hit.nz))*hit.inv);
                if(d>=0 && d<t) t=d;
            }
            if(t===Infinity) break;
            const layer=z=>Math.floor(f(f(f(z-lo[2])/delta[2])+.5));
            if(inside) {
                const end=Math.min(n-1,layer(f(start+t)));
                for(let z=layer(start);z<end;z++) cells[z*n*n+column]=1;
            }
            inside=!inside;
            start=f(start+f(t+eps));
        }
    }
    return cells;
}

// Fast marching with 26-connected boundary seeds and Euclidean distance
// to the source voxel. Each seed starts half a voxel diagonal from the edge.
export function distanceField(volume,n) {
    const result=F(volume.length).fill(Infinity);
    const heap=[],stride=n*n;
    const delta=[];
    for(let z=-1;z<=1;z++) for(let y=-1;y<=1;y++) for(let x=-1;x<=1;x++) {
        if(x||y||z) delta.push([x,y,z,z*stride+y*n+x,f(Math.sqrt(x*x+y*y+z*z)*.5)]);
    }
    // Each unvisited voxel may have multiple candidates. Preserve heap
    // insertion order and the right-child tie break for equidistant seeds.
    function rise(node,k,top) {
        while(k>top) {
            const parent=(k-1)>>1;
            if(heap[parent].d<=node.d) break;
            heap[k]=heap[parent];k=parent;
        }
        heap[k]=node;
    }
    function sink(node,top) {
        let k=top;
        while(2*k+1<heap.length) {
            let child=k*2+1;
            if(child+1<heap.length && heap[child+1].d<=heap[child].d) child++;
            heap[k]=heap[child];k=child;
        }
        rise(node,k,top);
    }
    // The lattice has a two-voxel border, so all occupied samples
    // have a complete neighborhood.
    for(let i=0;i<volume.length;i++) if(volume[i]) {
        for(const [,,,offset,half] of delta) {
            const j=i+offset;
            if(!volume[j]) {
                result[i]=Math.min(half,result[i]);
                result[j]=Math.min(half,result[j]);
            }
        }
    }
    for(let i=0;i<result.length;i++) if(result[i]!==Infinity) heap.push({i,d:result[i],s:i});
    result.fill(Infinity);
    for(let k=(heap.length>>1)-1;k>=0;k--) sink(heap[k],k);
    while(heap.length) {
        const {i,d,s}=heap[0],last=heap.pop();
        if(heap.length) sink(last,0);
        if(result[i]!==Infinity) continue;
        result[i]=d;
        const sx=s%n,sy=Math.floor(s/n)%n,sz=Math.floor(s/stride);
        const x=i%n,y=Math.floor(i/n)%n,z=Math.floor(i/stride);
        for(const [dx,dy,dz,offset] of delta) {
            const j=i+offset;
            if(x+dx<0 || x+dx>=n || y+dy<0 || y+dy>=n || z+dz<0 || z+dz>=n || result[j]!==Infinity) continue;
            const distance=f(Math.sqrt((x+dx-sx)**2+(y+dy-sy)**2+(z+dz-sz)**2));
            rise({i:j,d:f(distance+result[s]),s},heap.length,0);
        }
    }
    for(let i=0;i<result.length;i++) result[i]*=f((volume[i]?-1:1)/n);
    return result;
}
export function gradient(sdf,n,i) {
    return unit([1,n,n*n].map(d=>f(f(sdf[i+d]-sdf[i-d])*n*.5)));
}
