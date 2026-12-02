uniform sampler2D uGradientTexture;
uniform float uTime;

varying vec3 vColor;
varying float vWater;
varying vec2 vWorld;

void main()
{
    vec3 color = vColor;
    // a gentle shimmer on the water: two slow ripples crossing
    float ripple = sin(vWorld.x * 0.55 + uTime * 1.2 + sin(vWorld.y * 0.3)) * sin(vWorld.y * 0.6 - uTime * 0.9 + sin(vWorld.x * 0.25));
    color += vWater * smoothstep(0.55, 1.0, ripple) * 0.07;
    
    gl_FragColor = vec4(color, 1.0);
    // gl_FragColor = vec4(vColor, 1.0);
}