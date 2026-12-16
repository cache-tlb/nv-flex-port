#pragma once
// Optional, read-only instrumentation included by the two demo builds.
// Record float bits, not decimal approximations. The two backends are run
// in separate processes, so exclude pointers and API resource handles.
template<class T>
static void auditValue(const char* name,const T& value) {
    static const char digits[]="0123456789abcdef";
    const auto* bytes=reinterpret_cast<const unsigned char*>(&value);
    char text[2*sizeof(T)+1]{};
    for(size_t i=0;i<sizeof(T);++i) {
        text[2*i]=digits[bytes[i]>>4];
        text[2*i+1]=digits[bytes[i]&15];
    }
    printf("audit %s %s\n",name,text);
}

template<class T>
static void auditArray(const char* name,const NvFlexVector<T>& values,int count=-1) {
    if(count<0) count=values.count;
    const auto* bytes=reinterpret_cast<const unsigned char*>(values.mappedPtr);
    unsigned long long hash=14695981039346656037ull;
    for(size_t i=0;i<sizeof(T)*count;++i)
        hash=(hash^bytes[i])*1099511628211ull;
    printf("audit %s %d-%016llx\n",name,count,hash);
}

static void auditInitial(int count) {
    auditValue("solver",g_solverDesc);
    auditArray("positions",g_buffers->positions,count);
    auditArray("velocities",g_buffers->velocities,count);
    auditArray("phases",g_buffers->phases,count);
    auditArray("active",g_buffers->activeIndices);
    auditArray("rigidOffsets",g_buffers->rigidOffsets);
    auditArray("rigidIndices",g_buffers->rigidIndices);
    auditArray("rigidCoefficients",g_buffers->rigidCoefficients);
    auditArray("rigidLocalPositions",g_buffers->rigidLocalPositions);
    auditArray("rigidLocalNormals",g_buffers->rigidLocalNormals);
    auditArray("springIndices",g_buffers->springIndices);
    auditArray("springLengths",g_buffers->springLengths);
    auditArray("springStiffness",g_buffers->springStiffness);
    auditArray("triangles",g_buffers->triangles);
    auditArray("shapePositions",g_buffers->shapePositions);
    auditArray("shapeRotations",g_buffers->shapeRotations);
    auditArray("shapeFlags",g_buffers->shapeFlags);
}

static void auditStep(float dt,int substeps,bool profile) {
    auditValue("dt",dt);
    auditValue("substeps",substeps);
    auditValue("profile",profile);
}

static void auditEmitters() {
    auditValue("emit",g_emit);
    for(const auto& e:g_emitters) {
        auditValue("enabled",e.mEnabled);
        if(!e.mEnabled) continue;
        auditValue("origin",e.mPos);
        auditValue("direction",e.mDir);
        auditValue("right",e.mRight);
        auditValue("speed",e.mSpeed);
        auditValue("width",e.mWidth);
        auditValue("leftOver",e.mLeftOver);
    }
}

static void auditDraw(float radius,float fov,float aspect,const Matrix44& transform) {
    auditValue("radius",radius);
    auditValue("fov",fov);
    auditValue("aspect",aspect);
    auditValue("light",transform);
    auditValue("points",g_drawPoints);
    auditValue("density",g_drawDensity);
    auditValue("ellipsoids",g_drawEllipsoids);
    auditValue("opaque",g_drawOpaque);
    auditValue("color",g_fluidColor);
    auditValue("blur",g_blur);
    auditValue("ior",g_ior);
    auditValue("diffuse",g_drawDiffuse);
    auditValue("diffuseScale",g_diffuseScale);
    auditValue("diffuseColor",g_diffuseColor);
    auditValue("diffuseMotion",g_diffuseMotionScale);
    auditValue("inscatter",g_diffuseInscatter);
    auditValue("outscatter",g_diffuseOutscatter);
    auditValue("diffuseShadow",g_diffuseShadow);
}
