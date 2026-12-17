cmake_minimum_required(VERSION 3.21)
project(FlexGL LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT WIN32 OR NOT CMAKE_SIZEOF_VOID_P EQUAL 8)
  message(FATAL_ERROR "The bundled SDL2 binary requires Windows x64")
endif()
set(SDL2 "${CMAKE_CURRENT_SOURCE_DIR}/external/SDL2-2.0.4")
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY "${CMAKE_CURRENT_BINARY_DIR}/bin/$<CONFIG>")
add_compile_definitions(_HAS_AUTO_PTR_ETC=1 _HAS_STD_BYTE=0 SDL_MAIN_HANDLED _CRT_SECURE_NO_WARNINGS)
if(MSVC)
  add_compile_options(/MP /utf-8 /wd4244 /wd4267 /wd4305 /wd4996)
endif()

add_library(flexgl STATIC src/gl.cpp src/solver.cpp src/geometry.cpp src/surface.cpp src/constraints.cpp src/step.cpp src/demo_gpu.cpp
    external/glad/src/glad.c)
target_include_directories(flexgl PUBLIC src include external/glad/include "${SDL2}/include")
target_link_libraries(flexgl PUBLIC "${SDL2}/lib/x64/SDL2.lib" opengl32)
set(core aabbtree core extrude maths mesh perlin pfm platform png sdf tga voxelize)
list(TRANSFORM core PREPEND "core/")
list(TRANSFORM core APPEND ".cpp")
set(ext Cloth Container Rigid Soft)
list(TRANSFORM ext PREPEND "extensions/flexExt")
list(TRANSFORM ext APPEND ".cpp")
add_executable(flex_demo extensions/movingFrameSetup.cpp demo/main.cpp demo/shadersDemoContext.cpp
  demo/opengl/shadersGL.cpp demo/imgui.cpp demo/opengl/imguiRenderGL.cpp demo/opengl/shader.cpp ${core} ${ext})
# Build the original scene expressions in the SDK's pre-C++17 language mode.
set_property(TARGET flex_demo PROPERTY CXX_STANDARD 14)
target_include_directories(flex_demo PRIVATE demo demo/opengl)
target_link_libraries(flex_demo PRIVATE flexgl)
add_executable(flex_tests tests/tests.cpp)
target_link_libraries(flex_tests PRIVATE flexgl)
add_custom_target(stage ALL
  COMMAND ${CMAKE_COMMAND} -E make_directory "${CMAKE_RUNTIME_OUTPUT_DIRECTORY}"
  COMMAND ${CMAKE_COMMAND} -E copy_if_different "${SDL2}/lib/x64/SDL2.dll" "${SDL2}/COPYING.txt"
          "${CMAKE_CURRENT_SOURCE_DIR}/licenses/FleX/LICENSE.txt" "${CMAKE_RUNTIME_OUTPUT_DIRECTORY}"
  COMMAND ${CMAKE_COMMAND} -E copy_directory "${CMAKE_CURRENT_SOURCE_DIR}/shaders" "${CMAKE_RUNTIME_OUTPUT_DIRECTORY}/shaders"
  COMMAND ${CMAKE_COMMAND} -E copy_directory "${CMAKE_CURRENT_SOURCE_DIR}/data" "${CMAKE_CURRENT_BINARY_DIR}/data"
  VERBATIM)
add_dependencies(flex_tests stage)
add_dependencies(flex_demo stage)
enable_testing()
add_test(NAME gpu COMMAND flex_tests)
add_test(NAME mixed COMMAND flex_demo -hidden -frames=8 -windowed=640x400 -vsync=0)
add_test(NAME water COMMAND flex_demo -hidden -scene=DamBreak -surface -frames=12 -windowed=640x400 -vsync=0)
