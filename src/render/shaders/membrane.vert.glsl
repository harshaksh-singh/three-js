// Every vertex sits on one solver node. The field texture holds that node's
// height (r) and vertical speed (g); nothing here invents motion of its own.

uniform sampler2D uField;
uniform float uSpacing;

out vec3 vWorld;
out vec3 vNormal;
out vec2 vUv;
out float vSpeed;

void main() {
  ivec2 last = textureSize(uField, 0) - 1;
  ivec2 node = ivec2(floor(uv * vec2(last) + 0.5));

  vec2 state = texelFetch(uField, node, 0).rg;
  float west = texelFetch(uField, max(node - ivec2(1, 0), ivec2(0)), 0).r;
  float east = texelFetch(uField, min(node + ivec2(1, 0), last), 0).r;
  float north = texelFetch(uField, max(node - ivec2(0, 1), ivec2(0)), 0).r;
  float south = texelFetch(uField, min(node + ivec2(0, 1), last), 0).r;

  vec4 world = modelMatrix * vec4(position.x, state.r, position.z, 1.0);

  vWorld = world.xyz;
  vNormal = normalize(vec3(west - east, 2.0 * uSpacing, north - south));
  vUv = uv;
  vSpeed = state.g;

  gl_Position = projectionMatrix * viewMatrix * world;
}
