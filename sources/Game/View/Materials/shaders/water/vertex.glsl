varying vec2 vWorld;
varying float vDepth;
varying vec4 vClip;

void main()
{
    vec4 modelPosition = modelMatrix * vec4(position, 1.0);
    vWorld = modelPosition.xz;
    vec4 viewPosition = viewMatrix * modelPosition;
    vDepth = - viewPosition.z;
    gl_Position = projectionMatrix * viewPosition;
    vClip = gl_Position;
}
