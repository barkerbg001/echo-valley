uniform vec3 uPlayerPosition;
uniform float uLightnessSmoothness;
uniform float uFresnelOffset;
uniform float uFresnelScale;
uniform float uFresnelPower;
uniform vec3 uSunPosition;
uniform float uGrassDistance;
uniform sampler2D uTexture;
uniform sampler2D uFogTexture;
uniform float uFogBoost;
uniform float uWeatherLight;

varying vec3 vColor;
varying float vWater; // 1 on water, 0 on land (soft across the shore)
varying vec2 vWorld;

#include ../partials/inverseLerp.glsl
#include ../partials/remap.glsl
#include ../partials/getSunShade.glsl;
#include ../partials/getSunShadeColor.glsl;
#include ../partials/getSunReflection.glsl;
#include ../partials/getSunReflectionColor.glsl;
#include ../partials/getFogColor.glsl;
#include ../partials/getGrassAttenuation.glsl;
#include ../partials/getRestore.glsl;

void main()
{
    vec4 modelPosition = modelMatrix * vec4(position, 1.0);
    // Water: ground below the water line (0) is drawn as a flat surface there, coloured by depth
    float bed = modelPosition.y;
    float waterDepth = max(0.0, - bed);
    float water = step(bed, 0.0);
    modelPosition.y = max(bed, 0.0);
    vWater = water;
    vWorld = modelPosition.xz;
    vec4 viewPosition = viewMatrix * modelPosition;
    float depth = - viewPosition.z;
    gl_Position = projectionMatrix * viewPosition;

    // Terrain data
    vec4 terrainData = texture2D(uTexture, uv);
    vec3 normal = mix(terrainData.rgb, vec3(0.0, 1.0, 0.0), water); // the water is flat

    // Slope
    float slope = 1.0 - abs(dot(vec3(0.0, 1.0, 0.0), normal));

    vec3 viewDirection = normalize(modelPosition.xyz - cameraPosition);
    vec3 worldNormal = normalize(mat3(modelMatrix[0].xyz, modelMatrix[1].xyz, modelMatrix[2].xyz) * normal);
    vec3 viewNormal = normalize(normalMatrix * normal);

    // Color
    vec3 uGrassDefaultColor = vec3(0.52, 0.65, 0.26);
    vec3 uGrassShadedColor = vec3(0.52 / 1.3, 0.65 / 1.3, 0.26 / 1.3);
    
    // Grass distance attenuation
    // Terrain must match the bottom of the grass which is darker
    float grassDistanceAttenuation = getGrassAttenuation(modelPosition.xz);
    float grassSlopeAttenuation = smoothstep(remap(slope, 0.4, 0.5, 1.0, 0.0), 0.0, 1.0);
    float grassAttenuation = grassDistanceAttenuation * grassSlopeAttenuation;
    vec3 grassColor = mix(uGrassShadedColor, uGrassDefaultColor, 1.0 - grassAttenuation);

    vec3 color = getFadedColor(grassColor, modelPosition.xz);

    // water: pale at the very edge, clear green-blue in the shallows, deep blue further out
    vec3 waterColor = mix(vec3(0.33, 0.66, 0.66), vec3(0.12, 0.33, 0.52), smoothstep(0.0, 8.0, waterDepth));
    waterColor = mix(vec3(0.78, 0.88, 0.8), waterColor, smoothstep(0.0, 0.45, waterDepth));
    color = mix(color, waterColor, water);

    // Sun shade
    float sunShade = getSunShade(normal);
    color = getSunShadeColor(color, sunShade);

    // Sun reflection
    float sunReflection = getSunReflection(viewDirection, worldNormal, viewNormal);
    color = getSunReflectionColor(color, sunReflection);

    // Weather light: 1 in clear weather, dimmer under cloud, bright in a lightning flash
    color *= uWeatherLight;

    // Fog
    vec2 screenUv = (gl_Position.xy / gl_Position.w * 0.5) + 0.5;
    color = getFogColor(color, depth, screenUv);

    // vec3 dirtColor = vec3(0.3, 0.2, 0.1);
    // vec3 color = mix(dirtColor, grassColor, terrainData.g);

    // Varyings
    vColor = color;
}