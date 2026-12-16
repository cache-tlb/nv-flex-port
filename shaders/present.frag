#version 430
layout(binding=0) uniform sampler2D shaded;
layout(binding=1) uniform sampler2D filtered;
layout(location=0) uniform vec2 projection;
out vec4 color;
void main() {
    ivec2 p=ivec2(gl_FragCoord.xy);
    float z=texelFetch(filtered,p,0).x;
    if(z<=0.) discard;
    gl_FragDepth=0.5+0.5*(-projection.x+projection.y/z);
    color=texelFetch(shaded,p,0);
}
