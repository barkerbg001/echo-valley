uniform sampler2D uGradientTexture;
uniform float uTime;
uniform vec4 uCaveCut; // Grut's cave: the hillside is cut away over the way in
uniform float uCaveAngle;

varying vec3 vColor;
varying float vWater;
varying vec2 vWorld;

void main()
{
    if(uCaveCut.z > 0.0)
    {
        vec2 off = vWorld - uCaveCut.xy;
        float c = cos(uCaveAngle);
        float s = sin(uCaveAngle);
        vec2 local = vec2(off.x * c - off.y * s, off.x * s + off.y * c);
        if(abs(local.x) < uCaveCut.z && local.y < 0.0 && local.y > -uCaveCut.w)
            discard;
    }
    vec3 color = vColor;
    
    gl_FragColor = vec4(color, 1.0);
    // gl_FragColor = vec4(vColor, 1.0);
}