// Executed by Playwright while the scene is paused, before the first
// normal step. Match src/demo_audit.h directly, without loading a dump.
() => {
    const {data:d,m,dt,id}=app.solver;
    const bytes=a=>new Uint8Array(a.buffer,a.byteOffset,a.byteLength);
    const hex=a=>Array.from(bytes(a),b=>b.toString(16).padStart(2,'0')).join('');
    const hash=a=>{
        let h=14695981039346656037n;
        for(const b of bytes(a)) h=BigInt.asUintN(64,(h^BigInt(b))*1099511628211n);
        return a.length+'-'+h.toString(16).padStart(16,'0');
    };
    const ints=a=>a?new Int32Array(a.buffer,a.byteOffset,a.length):new Int32Array();
    const faces=ints(d.faces),particles=ints(d.local);
    const triangles=Int32Array.from({length:m[17]*3},(_,i)=>faces[i+Math.floor(i/3)]);
    const members=Int32Array.from({length:particles.length/4},(_,i)=>particles[4*i+3]);
    const stiffness=Float32Array.from({length:m[16]},(_,i)=>d.clusters[8*i+2]);
    return {
        solver:hex(new Int32Array([m[23],m[1],m[2],m[3],m[4]])),
        params:hex(d.params),
        dt:hex(new Float32Array([dt])),
        substeps:hex(new Int32Array([m[5]])),
        phases:hash(ints(d.phase).subarray(0,m[0])),
        triangles:hash(triangles),
        rigidIndices:hash(members),
        rigidCoefficients:hash(stiffness),
        density:hex(new Uint8Array([+app.renderer.density])),
        // Water Balloons attaches its springs on the first regular frame.
        springs:id===61?0:(d.edges?.length??0)/6
    };
}
