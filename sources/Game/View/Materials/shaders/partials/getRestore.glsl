// Repainting the valley (restoreLogic.js does the same sums): the untouched valley is faded towards
// straw, the camp is lush, and colour returns round each helped friend's home and along their trail
// to camp. xy of a spot is its home, w how far it has grown (0: none); a trail runs from the home
// (xy) towards camp (zw).
uniform float uFade;
uniform vec3 uRestoreCamp;
uniform vec4 uRestoreSpots[18];
uniform vec4 uRestoreTrails[18];
uniform float uRestoreRadius;
uniform float uRestoreWidth;

float getRestore(vec2 p)
{
    float r = 1.0 - smoothstep(uRestoreCamp.z * 0.7, uRestoreCamp.z, distance(p, uRestoreCamp.xy));
    for(int i = 0; i < 18; i++)
    {
        vec4 spot = uRestoreSpots[i];
        if(spot.w <= 0.0)
            continue;
        float radius = uRestoreRadius * spot.w;
        r = max(r, 1.0 - smoothstep(radius * 0.6, radius, distance(p, spot.xy)));
        vec4 trail = uRestoreTrails[i];
        vec2 a = trail.xy;
        vec2 ab = (trail.zw - trail.xy) * spot.w;
        float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 0.0001), 0.0, 1.0);
        r = max(r, 1.0 - smoothstep(uRestoreWidth * 0.5, uRestoreWidth, distance(p, a + ab * t)));
    }
    return r;
}

vec3 getFadedColor(vec3 color, vec2 p)
{
    if(uFade <= 0.0)
        return color;
    float amount = uFade * (1.0 - getRestore(p));
    float grey = dot(color, vec3(0.3, 0.59, 0.11));
    vec3 straw = vec3(grey * 1.14, grey * 1.04, grey * 0.74);
    return mix(color, straw, amount);
}
