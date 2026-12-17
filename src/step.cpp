#include "internal.h"

// Four-component rows match the std140 block in common.glsl.
struct Config {
    I4 limits,scene,step;
    V4 time,distances,friction,speed,damping,forces,fluid,render,foam,solver,gravity,wind;
    V4 planes[8];
};
static_assert(sizeof(Config)==23*16);

static float latticeDensity(float ratio) {
    // Recover kernel normalization from two particles at h/2, where
    // W / W(0) = 1/4. Interpolate the measured inverse mass on a log scale.
    constexpr float inverseMass[]={
        .050431911f,.082101561f,.126060903f,.187245935f,.272680104f,.382551044f,
        .525681615f,.718738258f,1.018922687f,1.534846306f,2.489835262f
    };
    if(ratio>.80f) return std::max(.1f,10.f*(1.f-ratio)*(1.f-ratio));
    if(ratio>=.30f) {
        float x=ratio*20.f-6.f;
        int i=std::clamp(int(x),0,9);
        float a=inverseMass[i],b=inverseMass[i+1];
        return 1.f/(a*std::pow(b/a,x-i));
    }
    // Finer than the measured range, approximate the mass on an FCC lattice.
    float spacing=ratio*1.02f/std::sqrt(2.f);
    int r=int(std::ceil(1.f/spacing));
    float sum=0;
    for(int i=-r;i<=r;++i) for(int j=-r;j<=r;++j) for(int k=-r;k<=r;++k) {
        if((i+j+k)%2!=0 || (i==0 && j==0 && k==0)) continue;
        float a=std::max(0.f,1.f-std::sqrt(float(i*i+j*j+k*k))*spacing);
        sum+=a*a;
    }
    return std::max(sum,0.1f);
}
void NvFlexSolver::step(float dt,int substeps) {
    auto& p=params;
    float h=std::max(1.e-5f,p.radius);
    float solid=p.solidRestDistance>0?p.solidRestDistance:h;
    float fluid=p.fluidRestDistance>0?p.fluidRestDistance:solid;
    int foamCap=desc.maxDiffuseParticles;
    Config c{
        {desc.maxParticles,desc.maxNeighborsPerParticle,desc.maxContactsPerParticle,buckets-1},
        {numShapes,std::clamp(p.numPlanes,0,8),numFields,numTris},
        {numInflatables,foamCap,0,int(frame++)},
        {dt/substeps,dt,h,h+std::max(0.f,p.particleCollisionMargin)},
        {solid,fluid,p.collisionDistance,p.shapeCollisionMargin},
        {p.dynamicFriction,p.staticFriction,p.particleFriction,p.restitution},
        {p.adhesion,p.sleepThreshold,p.maxSpeed,p.maxAcceleration},
        {p.shockPropagation,p.dissipation,p.damping,p.buoyancy},
        {p.drag,p.lift,p.cohesion,p.surfaceTension},
        {p.viscosity,p.vorticityConfinement,p.solidPressure,p.freeSurfaceDrag},
        {p.anisotropyScale,p.anisotropyMin,p.anisotropyMax,p.smoothing},
        {p.diffuseThreshold,p.diffuseBuoyancy,p.diffuseDrag,p.diffuseLifetime},
        {float(p.diffuseBallistic),std::max(p.relaxationFactor,0.f),float(p.relaxationMode==eNvFlexRelaxationLocal),
         1.f/latticeDensity(std::max(.15f,fluid/h))},
        {p.gravity[0],p.gravity[1],p.gravity[2],0},
        {p.wind[0],p.wind[1],p.wind[2],0}
    };
    memcpy(c.planes,p.planes,sizeof(c.planes));
    for(auto& t:stamps) glDeleteQueries(1,&t.query);
    stamps.clear();
    stamp(nullptr);
    bool aerodynamic=numTris && (p.drag || p.lift);
    auto updateNormals=[&]() {
        run("aero",n,{&ids,&x,&tmp,&triStarts,&tri,&faces,&normals,&aero});
    };
    for(int step=0;step<substeps;++step) {
        c.step[2]=step;
        config.alloc(sizeof(c),&c);
        glBindBufferBase(GL_UNIFORM_BUFFER,0,config.id);
        run("predict",n,{&ids,&x,&prev,&vel,&phase,&fields,&next});
        stamp(&NvFlexTimers::predict);
        // GetBounds and the broad phase share the extent of the predicted positions.
        run("bounds",n,{&ids,&x,&bounds},n);
        glMemoryBarrier(GL_UNIFORM_BARRIER_BIT);
        glBindBufferBase(GL_UNIFORM_BUFFER,1,bounds.id);
        stamp(&NvFlexTimers::updateBounds);
        head.clear(-1);
        run("grid",n,{&ids,&x,&head,&next});
        stamp(&NvFlexTimers::createGrid);
        run("neighbors",n,{&ids,&x,&head,&next,&phase,&rest,&counts,&neighbors});
        stamp(&NvFlexTimers::collideParticles);
        run("collide",n,{&ids,&x,&prev,&shapes,&geometry,&contactCount,&planes,&motion});
        stamp(&NvFlexTimers::collideShapes);
        for(int it=0;it<std::max(p.numIterations,1);++it) {
            run("density",n,{&ids,&x,&phase,&counts,&neighbors,&lambda,&density,&normals});
            stamp(&NvFlexTimers::calculateDensity);
            run("pairs",n,{&ids,&x,&prev,&phase,&counts,&neighbors,&lambda,&delta});
            stamp(&NvFlexTimers::solveDensities);
            if(edges.bytes) {
                run("springs",n,{&ids,&x,&springStarts,&edges,&delta});
                stamp(&NvFlexTimers::solveSprings);
            }
            if(numRigids) {
                run("rigid",numRigids,{&x,&clusters,&local,&rotation,&center},1);
                run("match",n,{&ids,&x,&clusterStarts,&membership,&local,&rotation,&center,&delta});
                // Match against the original rest pose for this iteration.
                // Update the material before projecting the accumulated deltas.
                if(hasPlasticity)
                    run("plastic",numRigids,{&x,&prev,&clusters,&local,&rotation,&center},1);
                if(rigidNormals.bytes)
                    run("rigid_normals",n,{&ids,&clusterStarts,&membership,&rotation,&rigidNormals,&normals});
                stamp(&NvFlexTimers::solveShapes);
            }
            if(numInflatables && numTris) {
                run("volume",numInflatables,{&x,&faces,&balloons},1);
                run("cloth",n,{&ids,&x,&triStarts,&tri,&faces,&balloons,&delta});
                stamp(&NvFlexTimers::solveInflatables);
            }
            run("project",n,{&ids,&x,&prev,&delta,&contactCount,&planes,&motion,&shapes});
            stamp(&NvFlexTimers::applyDeltas);
        }
        run("velocity",n,{&ids,&x,&prev,&vel,&contactCount,&planes,&motion,&tmp});
        if(aerodynamic) updateNormals();
        // The velocity pass reuses prev for the projected velocities and phase.
        // Neighbor forces sample these before contact and aerodynamic impulses.
        run("curl",n,{&ids,&x,&prev,&counts,&neighbors,&curl});
        run("finalize",n,{&ids,&x,&prev,&counts,&neighbors,aerodynamic?&aero:&tmp,&curl,&vel});
        stamp(&NvFlexTimers::solveVelocities);
    }
    if(numTris) {
        run("triangles",numTris,{&x,&faces,&triNormals});
        if(!aerodynamic) updateNormals();
        stamp(&NvFlexTimers::updateTriangles);
    }
    run("density",n,{&ids,&x,&phase,&counts,&neighbors,&lambda,&density,&normals});
    run("smooth",n,{&ids,&x,&phase,&counts,&neighbors,&smoothed,&normals});
    run("axes",n,{&ids,&smoothed,&phase,&counts,&neighbors,&axes[0],&axes[1],&axes[2]});
    stamp(&NvFlexTimers::calculateAnisotropy);
    if(foamCap>0) {
        // Newly emitted spray must be sampled, integrated and contained
        // by the same boundaries as surviving diffuse particles.
        // Emission is sampled at most once per update and at most 60 Hz.
        // Small relaxation steps must not each create a full spray layer.
        emissionClock+=60.0*dt;
        if(emissionClock>=1.0) {
            emissionClock-=std::floor(emissionClock);
            run("emit",n,{&ids,&x,&prev,&curl,&foam[0],&foamVel[0],&foamCount[0]});
        }
        foamCount[1].clear();
        run("sample_foam",foamCap,{&foam[0],&foamCount[0],&head,&next,&x,&phase,&vel,&foamSample});
        run("advect",foamCap,{&foam[0],&foamVel[0],&foamCount[0],&foamSample,&foam[1],&foamVel[1],&foamCount[1]});
        foam[0].swap(foam[1]); foamVel[0].swap(foamVel[1]); foamCount[0].swap(foamCount[1]);
        stamp(&NvFlexTimers::updateDiffuse);
    }
    glUseProgram(0);
    stamp(&NvFlexTimers::total);
}
