#define M_PI 3.1415926535897932384626433832795

uniform float uTime;
uniform float uGrassDistance;
uniform vec3 uPlayerPosition;
uniform float uTerrainSize;
uniform float uTerrainTextureSize;
uniform sampler2D uTerrainATexture;
uniform vec2 uTerrainAOffset;
uniform sampler2D uTerrainBTexture;
uniform vec2 uTerrainBOffset;
uniform sampler2D uTerrainCTexture;
uniform vec2 uTerrainCOffset;
uniform sampler2D uTerrainDTexture;
uniform vec2 uTerrainDOffset;
uniform sampler2D uNoiseTexture;
uniform float uFresnelOffset;
uniform float uFresnelScale;
uniform float uFresnelPower;
uniform vec3 uSunPosition;
uniform float uWeatherLight;
uniform sampler2D uPathMap; // the mountain trails: no grass on them
uniform vec3 uPathArea;
uniform vec3 uClearing; // x, z and radius of a trampled patch (the camp); radius 0: none
uniform vec3 uClearingB; // and another (the floor of Grut's cave)
uniform vec4 uClearingRect; // a turned box: x, z, half width, half depth (the dojo and its yard); width 0: none
uniform float uClearingAngle;
uniform vec4 uClearingRectB; // and another (Kage's hideout, its cellar, steps and path)
uniform float uClearingAngleB;
uniform vec3 uPatches[16]; // little trampled patches under the corners and things set down at camp (radius 0: none)
uniform vec3 uTrample[20]; // grass pressed down round the player and the animals near them (radius 0: none)

attribute vec2 center;
// attribute float tipness;

varying vec3 vColor;

#include ../partials/inverseLerp.glsl
#include ../partials/remap.glsl
#include ../partials/getSunShade.glsl;
#include ../partials/getSunShadeColor.glsl;
#include ../partials/getSunReflection.glsl;
#include ../partials/getSunReflectionColor.glsl;
#include ../partials/getGrassAttenuation.glsl;
#include ../partials/getRotatePivot2d.glsl;
#include ../partials/getRestore.glsl;

void main()
{
    // Recalculate center and keep around player
    vec2 newCenter = center;
    newCenter -= uPlayerPosition.xz;
    float halfSize = uGrassDistance * 0.5;
    newCenter.x = mod(newCenter.x + halfSize, uGrassDistance) - halfSize;
    newCenter.y = mod(newCenter.y + halfSize, uGrassDistance) - halfSize; // Y considered as Z
    vec4 modelCenter = modelMatrix * vec4(newCenter.x, 0.0, newCenter.y, 1.0);

    // Move grass to center
    vec4 modelPosition = modelMatrix * vec4(position, 1.0);
    modelPosition.xz += newCenter; // Y considered as Z

    // Rotate blade to face camera
    float angleToCamera = atan(modelCenter.x - cameraPosition.x, modelCenter.z - cameraPosition.z);
    modelPosition.xz = getRotatePivot2d(modelPosition.xz, angleToCamera, modelCenter.xz);

    // Terrains data
    vec2 terrainAUv = (modelPosition.xz - uTerrainAOffset.xy) / uTerrainSize;
    vec2 terrainBUv = (modelPosition.xz - uTerrainBOffset.xy) / uTerrainSize;
    vec2 terrainCUv = (modelPosition.xz - uTerrainCOffset.xy) / uTerrainSize;
    vec2 terrainDUv = (modelPosition.xz - uTerrainDOffset.xy) / uTerrainSize;

    float fragmentSize = 1.0 / uTerrainTextureSize;
    vec4 terrainAColor = texture2D(uTerrainATexture, terrainAUv * (1.0 - fragmentSize) + fragmentSize * 0.5);
    vec4 terrainBColor = texture2D(uTerrainBTexture, terrainBUv * (1.0 - fragmentSize) + fragmentSize * 0.5);
    vec4 terrainCColor = texture2D(uTerrainCTexture, terrainCUv * (1.0 - fragmentSize) + fragmentSize * 0.5);
    vec4 terrainDColor = texture2D(uTerrainDTexture, terrainDUv * (1.0 - fragmentSize) + fragmentSize * 0.5);

    vec4 terrainData = vec4(0);
    terrainData += step(0.0, terrainAUv.x) * step(terrainAUv.x, 1.0) * step(0.0, terrainAUv.y) * step(terrainAUv.y, 1.0) * terrainAColor;
    terrainData += step(0.0, terrainBUv.x) * step(terrainBUv.x, 1.0) * step(0.0, terrainBUv.y) * step(terrainBUv.y, 1.0) * terrainBColor;
    terrainData += step(0.0, terrainCUv.x) * step(terrainCUv.x, 1.0) * step(0.0, terrainCUv.y) * step(terrainCUv.y, 1.0) * terrainCColor;
    terrainData += step(0.0, terrainDUv.x) * step(terrainDUv.x, 1.0) * step(0.0, terrainDUv.y) * step(terrainDUv.y, 1.0) * terrainDColor;

    vec3 normal = terrainData.rgb;

    modelPosition.y += terrainData.a;
    modelCenter.y += terrainData.a;

    // Slope
    float slope = 1.0 - abs(dot(vec3(0.0, 1.0, 0.0), normal));

    // Attenuation
    float distanceScale = getGrassAttenuation(modelCenter.xz);
    float slopeScale = smoothstep(remap(slope, 0.4, 0.5, 1.0, 0.0), 0.0, 1.0);
    float scale = distanceScale * slopeScale;
    scale *= smoothstep(0.02, 0.3, modelCenter.y); // no grass under the water
    scale *= 1.0 - texture2D(uPathMap, (modelCenter.xz - uPathArea.xy) / uPathArea.z).r; // nor on the trails
    if(uClearing.z > 0.0)
        scale *= mix(0.12, 1.0, smoothstep(uClearing.z * 0.65, uClearing.z, distance(modelCenter.xz, uClearing.xy)));
    if(uClearingB.z > 0.0)
        scale *= mix(0.05, 1.0, smoothstep(uClearingB.z * 0.85, uClearingB.z, distance(modelCenter.xz, uClearingB.xy)));
    if(uClearingRect.z > 0.0)
    {
        vec2 off = modelCenter.xz - uClearingRect.xy;
        float c = cos(uClearingAngle);
        float s = sin(uClearingAngle);
        vec2 local = vec2(off.x * c - off.y * s, off.x * s + off.y * c);
        vec2 edge = abs(local) - uClearingRect.zw;
        scale *= mix(0.08, 1.0, smoothstep(-1.0, 0.5, max(edge.x, edge.y)));
    }
    if(uClearingRectB.z > 0.0)
    {
        vec2 off = modelCenter.xz - uClearingRectB.xy;
        float c = cos(uClearingAngleB);
        float s = sin(uClearingAngleB);
        vec2 local = vec2(off.x * c - off.y * s, off.x * s + off.y * c);
        vec2 edge = abs(local) - uClearingRectB.zw;
        scale *= mix(0.0, 1.0, smoothstep(-1.0, 0.5, max(edge.x, edge.y)));
    }
    for(int i = 0; i < 16; i++)
    {
        vec3 trodden = uPatches[i];
        if(trodden.z > 0.0)
            scale *= mix(0.15, 1.0, smoothstep(trodden.z * 0.55, trodden.z, distance(modelCenter.xz, trodden.xy)));
    }
    for(int i = 0; i < 20; i++)
    {
        vec3 pressed = uTrample[i];
        if(pressed.z > 0.0)
            scale *= mix(0.15, 1.0, smoothstep(pressed.z * 0.45, pressed.z, distance(modelCenter.xz, pressed.xy)));
    }
    modelPosition.xyz = mix(modelCenter.xyz, modelPosition.xyz, scale);

    // Tipness
    float tipness = step(2.0, mod(float(gl_VertexID) + 1.0, 3.0));

    // Wind
    vec2 noiseUv = modelPosition.xz * 0.02 + uTime * 0.05;
    vec4 noiseColor = texture2D(uNoiseTexture, noiseUv);
    modelPosition.x += (noiseColor.x - 0.5) * tipness * scale;
    modelPosition.z += (noiseColor.y - 0.5) * tipness * scale;

    // Final position
    vec4 viewPosition = viewMatrix * modelPosition;
    gl_Position = projectionMatrix * viewPosition;
    
    vec3 viewDirection = normalize(modelPosition.xyz - cameraPosition);
    // vec3 normal = vec3(0.0, 1.0, 0.0);
    vec3 worldNormal = normalize(mat3(modelMatrix[0].xyz, modelMatrix[1].xyz, modelMatrix[2].xyz) * normal);
    vec3 viewNormal = normalize(normalMatrix * normal);

    // Grass color
    vec3 uGrassDefaultColor = vec3(0.52, 0.65, 0.26);
    vec3 uGrassShadedColor = vec3(0.52 / 1.3, 0.65 / 1.3, 0.26 / 1.3);
    vec3 lowColor = mix(uGrassShadedColor, uGrassDefaultColor, 1.0 - scale); // Match the terrain
    vec3 color = getFadedColor(mix(lowColor, uGrassDefaultColor, tipness), modelCenter.xz);

    // Sun shade
    float sunShade = getSunShade(normal);
    color = getSunShadeColor(color, sunShade);

    // Sun reflection
    float sunReflection = getSunReflection(viewDirection, worldNormal, viewNormal);
    color = getSunReflectionColor(color, sunReflection);

    // Weather light: 1 in clear weather
    color *= uWeatherLight;

    vColor = color;
    // vColor = vec3(slope);
}