uniform float uTime;
uniform float uDaylight;
uniform float uWeatherLight;
uniform sampler2D uFogTexture;
uniform float uFogBoost;

varying vec2 vWorld;
varying float vDepth;
varying vec4 vClip;

#include ../partials/getFogColor.glsl;

// The water's surface: see-through near by (the lake bed shows, sandy in the shallows, dark where
// deep), more solid further off as the light skims it, with a slow shimmer of crossing ripples.
// From below, it is the bright ceiling of the water.
void main()
{
    vec3 color = vec3(0.24, 0.55, 0.62);
    float ripple = sin(vWorld.x * 0.55 + uTime * 1.2 + sin(vWorld.y * 0.3)) * sin(vWorld.y * 0.6 - uTime * 0.9 + sin(vWorld.x * 0.25));
    color += smoothstep(0.55, 1.0, ripple) * 0.12;
    float alpha = mix(0.45, 0.88, smoothstep(12.0, 220.0, vDepth));
    if(!gl_FrontFacing)
    {
        color = vec3(0.42, 0.72, 0.78) + smoothstep(0.4, 1.0, ripple) * 0.15;
        alpha = 0.75;
    }
    color *= uDaylight * uWeatherLight;
    vec2 screenUv = (vClip.xy / vClip.w) * 0.5 + 0.5;
    color = getFogColor(color, vDepth, screenUv);
    gl_FragColor = vec4(color, alpha);
}
