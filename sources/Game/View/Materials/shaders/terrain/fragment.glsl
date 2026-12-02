uniform sampler2D uGradientTexture;
uniform float uTime;

varying vec3 vColor;
varying float vWater;
varying vec2 vWorld;

void main()
{
    vec3 color = vColor;
    
    gl_FragColor = vec4(color, 1.0);
    // gl_FragColor = vec4(vColor, 1.0);
}