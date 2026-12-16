#pragma once
#include <NvFlexExt.h>

// Hooks for the GL demo's renderable meshes. Mesh keys are valid for the
// solver lifetime. Static attributes are copied only on the first draw.
void flexSkin(NvFlexSolver* solver,const void* mesh,int vertices,const void* positions,
              const void* normals,const int* indices,const float* weights,int rigidCount,
              const int* rigidSizes,int offset=0,const void* pivots=nullptr,int pivotCount=0);
unsigned flexVertexBuffer(NvFlexSolver* solver,const void* mesh);
