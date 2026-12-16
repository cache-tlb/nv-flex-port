cmake_minimum_required(VERSION 3.21)
project(FlexGL LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT WIN32 OR NOT CMAKE_SIZEOF_VOID_P EQUAL 8)
  message(FATAL_ERROR "The bundled SDL2 binary requires Windows x64")
endif()
find_package(Python3 REQUIRED COMPONENTS Interpreter)
set(F "${CMAKE_CURRENT_SOURCE_DIR}/ref/FleX")
set(S "${F}/external/SDL2-2.0.4")
set(G "${CMAKE_CURRENT_BINARY_DIR}/generated")
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY "${CMAKE_CURRENT_BINARY_DIR}/bin/$<CONFIG>")
add_compile_definitions(_HAS_AUTO_PTR_ETC=1 _HAS_STD_BYTE=0 SDL_MAIN_HANDLED _CRT_SECURE_NO_WARNINGS)
if(MSVC)
  add_compile_options(/MP /utf-8 /wd4244 /wd4267 /wd4305 /wd4996)
endif()

add_custom_command(OUTPUT ${G}/movingFrameSetup.cpp ${G}/main.cpp ${G}/shadersGL.cpp ${G}/shadersDemoContext.cpp
  COMMAND Python3::Interpreter ${CMAKE_CURRENT_SOURCE_DIR}/tools/adapt.py ${F} ${G}
  DEPENDS tools/adapt.py ${F}/extensions/flexExtMovingFrame.cpp ${F}/demo/helpers.h ${F}/demo/scenes.h
          ${F}/demo/scenes/googun.h ${F}/demo/scenes/softbody.h ${F}/demo/scenes/initialoverlap.h
          ${F}/demo/scenes/localspacecloth.h ${F}/demo/scenes/localspacefluid.h
          ${F}/demo/main.cpp ${F}/demo/opengl/shadersGL.cpp ${F}/demo/shadersDemoContext.cpp
  VERBATIM)
add_library(flexgl STATIC src/gl.cpp src/solver.cpp src/geometry.cpp src/surface.cpp src/constraints.cpp src/step.cpp src/demo_gpu.cpp
    ${F}/external/glad/src/glad.c)
target_include_directories(flexgl PUBLIC src ${F}/include ${F}/external/glad/include ${S}/include)
target_link_libraries(flexgl PUBLIC "${S}/lib/x64/SDL2.lib" opengl32)
set(core aabbtree core extrude maths mesh perlin pfm platform png sdf tga voxelize)
list(TRANSFORM core PREPEND "${F}/core/")
list(TRANSFORM core APPEND ".cpp")
set(ext Cloth Container Rigid Soft)
list(TRANSFORM ext PREPEND "${F}/extensions/flexExt")
list(TRANSFORM ext APPEND ".cpp")
add_executable(flex_demo ${G}/movingFrameSetup.cpp ${G}/main.cpp ${G}/shadersDemoContext.cpp ${G}/shadersGL.cpp
  ${F}/demo/imgui.cpp ${F}/demo/opengl/imguiRenderGL.cpp ${F}/demo/opengl/shader.cpp ${core} ${ext})
# Build the original scene expressions in the SDK's pre-C++17 language mode.
set_property(TARGET flex_demo PROPERTY CXX_STANDARD 14)
target_include_directories(flex_demo PRIVATE ${F} ${F}/demo ${F}/demo/opengl)
target_link_libraries(flex_demo PRIVATE flexgl)
add_executable(flex_tests tests/tests.cpp)
target_link_libraries(flex_tests PRIVATE flexgl)
add_custom_target(stage ALL
  COMMAND ${CMAKE_COMMAND} -E make_directory "${CMAKE_RUNTIME_OUTPUT_DIRECTORY}"
  COMMAND ${CMAKE_COMMAND} -E copy_if_different "${S}/lib/x64/SDL2.dll" "${F}/LICENSE.txt" "${CMAKE_RUNTIME_OUTPUT_DIRECTORY}"
  COMMAND ${CMAKE_COMMAND} -E copy_directory "${CMAKE_CURRENT_SOURCE_DIR}/shaders" "${CMAKE_RUNTIME_OUTPUT_DIRECTORY}/shaders"
  COMMAND ${CMAKE_COMMAND} -E copy_directory "${F}/data" "${CMAKE_CURRENT_BINARY_DIR}/data"
  VERBATIM)
add_dependencies(flex_tests stage)
add_dependencies(flex_demo stage)
enable_testing()
add_test(NAME gpu COMMAND flex_tests)
add_test(NAME mixed COMMAND flex_demo -hidden -frames=8 -windowed=640x400 -vsync=0)
add_test(NAME water COMMAND flex_demo -hidden -scene=DamBreak -surface -frames=12 -windowed=640x400 -vsync=0)
