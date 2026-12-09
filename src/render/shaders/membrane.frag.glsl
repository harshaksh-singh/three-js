// Colours the membrane from solver data only: slope and vertical speed decide
// how hot a patch looks, so anything that glows is genuinely moving.

// Signed distance to the edge of each region, in grid cells, packed so that
// 0.5 is the edge itself. uRegions: r membrane, b pinned.
// uMaterials: r gel, g drumskin, b slack, a glass.
uniform sampler2D uRegions;
uniform sampler2D uMaterials;
uniform float uNodes;
uniform float uReach;
uniform float uTime;
uniform vec4 uReticle; // xz centre, radius, charge (radius 0 hides it)
uniform vec4 uBlobs[16]; // xz centre, radius, height above the surface
uniform int uBlobCount;

in vec3 vWorld;
in vec3 vNormal;
in vec2 vUv;
in float vSpeed;

out vec4 fragColor;

const vec3 BASE = vec3(0.010, 0.017, 0.036);
const vec3 COOL = vec3(0.08, 0.72, 1.00);
const vec3 HOT = vec3(1.00, 0.22, 0.52);
const vec3 FLARE = vec3(1.00, 0.80, 0.42);
const vec3 GEL_BODY = vec3(0.050, 0.014, 0.090);
const vec3 GEL_LINE = vec3(0.62, 0.34, 1.00);
const vec3 SKIN_BODY = vec3(0.030, 0.046, 0.075);
const vec3 SKIN_LINE = vec3(0.80, 0.94, 1.00);
const vec3 SLACK_BODY = vec3(0.016, 0.032, 0.018);
const vec3 SLACK_LINE = vec3(0.34, 0.95, 0.46);
const vec3 GLASS_BODY = vec3(0.070, 0.100, 0.125);
const vec3 GLASS_LINE = vec3(0.86, 1.00, 0.98);
const vec3 STEEL = vec3(0.030, 0.038, 0.055);
// A low light makes shallow slopes read clearly.
const vec3 KEY_LIGHT = normalize(vec3(0.55, 0.50, 0.40));

// Anti-aliased lines every `cell` metres. Fades out once lines get closer than a pixel.
float gridLines(vec2 p, float cell, float width) {
  vec2 pixel = fwidth(p);
  vec2 dist = abs(fract(p / cell - 0.5) - 0.5) * cell;
  vec2 line = 1.0 - smoothstep(vec2(width), vec2(width) + pixel, dist);
  vec2 visible = clamp(1.0 - pixel / (cell * 0.35), 0.0, 1.0);
  return max(line.x * visible.x, line.y * visible.y);
}

// Anti-aliased parallel lines wherever `along` passes a multiple of `cell`.
float hatch(float along, float cell, float width) {
  float pixel = fwidth(along);
  float dist = abs(fract(along / cell - 0.5) - 0.5) * cell;
  float line = 1.0 - smoothstep(width, width + pixel, dist);
  return line * clamp(1.0 - pixel / (cell * 0.35), 0.0, 1.0);
}

// 1 inside a region, 0 outside, with a one pixel wide transition.
float coverage(float toEdge) {
  return clamp(toEdge / max(fwidth(toEdge), 1e-4) + 0.5, 0.0, 1.0);
}

void main() {
  vec2 regionUv = (vUv * (uNodes - 1.0) + 0.5) / uNodes;
  vec3 edge = (texture(uRegions, regionUv).rgb - 0.5) * 2.0 * uReach;
  if (edge.r < 0.0) discard;

  vec4 kind = (texture(uMaterials, regionUv) - 0.5) * 2.0 * uReach;
  float gel = coverage(kind.r);
  float skin = coverage(kind.g);
  float slack = coverage(kind.b);
  float glass = coverage(kind.a);
  float pinned = coverage(edge.b);

  vec3 normal = normalize(vNormal);
  vec3 view = normalize(cameraPosition - vWorld);
  if (dot(normal, view) < 0.0) normal = -normal;

  float slope = length(normal.xz) / max(normal.y, 0.05);
  float energy = clamp(abs(vSpeed) / 4.0 + slope * 2.0, 0.0, 1.0);

  vec3 glow = mix(COOL, HOT, smoothstep(0.15, 0.62, energy));
  glow = mix(glow, FLARE, smoothstep(0.72, 1.00, energy));
  glow = mix(glow, GEL_LINE, gel * (1.0 - energy));
  glow = mix(glow, SKIN_LINE, skin * (1.0 - energy));
  glow = mix(glow, SLACK_LINE, slack * (1.0 - energy));
  glow = mix(glow, GLASS_LINE, glass * (1.0 - energy));

  float diffuse = max(dot(normal, KEY_LIGHT), 0.0);
  float sheen = pow(max(dot(normal, normalize(KEY_LIGHT + view)), 0.0), 60.0);
  float fresnel = pow(1.0 - max(dot(normal, view), 0.0), 3.0);

  vec3 body = mix(BASE, GEL_BODY, gel);
  body = mix(body, SKIN_BODY, skin);
  body = mix(body, SLACK_BODY, slack);
  body = mix(body, GLASS_BODY, glass);
  vec3 color = body * (0.15 + 2.2 * diffuse);
  color *= 1.0 + clamp(vWorld.y, -0.45, 0.45) * 1.8;
  color += vec3(0.03, 0.08, 0.15) * fresnel;
  // Glass catches the light harder than anything else on the floor.
  color += vec3(0.45, 0.75, 1.00) * sheen * (0.30 + 0.50 * glass);
  color += glow * energy * energy * 0.35;

  // Shadows under the balls: tight and dark when touching, wide and faint when high up.
  for (int i = 0; i < 16; i++) {
    if (i >= uBlobCount) break;
    vec4 blob = uBlobs[i];
    float spread = blob.z * (1.0 + blob.w * 0.45);
    float shade = 1.0 - smoothstep(spread * 0.5, spread * 1.35, distance(vWorld.xz, blob.xy));
    color *= 1.0 - 0.8 * shade / (1.0 + blob.w * 0.8);
  }

  float fine = gridLines(vWorld.xz, 1.0, 0.012);
  float major = gridLines(vWorld.xz, 5.0, 0.028);
  float lines = fine * mix(0.30, 0.10, max(gel, slack)) + major * 0.80;
  // Drumskin is drawn tight, with a finer weave; slack hangs loose, in wavy diagonals.
  lines += gridLines(vWorld.xz, 0.5, 0.008) * skin * 0.22;
  vec2 loose = vWorld.xz + 0.12 * sin(vWorld.zx * 2.2 + uTime * 0.6);
  lines += gridLines(vec2(loose.x + loose.y, loose.x - loose.y), 1.4, 0.014) * slack * 0.30;
  // Glass is hatched one way only, thin, straight and bright, like scratches on a pane.
  lines += hatch(vWorld.x + vWorld.z, 0.6, 0.007) * glass * 0.70;
  color += glow * lines * (0.30 + 3.0 * energy);

  // Gel reads as a field of slow pulsing dots, so it is recognisable without colour too.
  vec2 dotCell = fract(vWorld.xz * 2.0) - 0.5;
  float dots = 1.0 - smoothstep(0.09, 0.15, length(dotCell));
  color += GEL_LINE * dots * gel * (0.14 + 0.06 * sin(uTime * 1.7 + vWorld.x * 0.6));
  // Each material is outlined, so its border is clear even where the colours are close.
  vec4 border = 1.0 - smoothstep(0.0, 0.22, abs(kind));
  vec3 outline =
    GEL_LINE * border.r + SKIN_LINE * border.g + SLACK_LINE * border.b + GLASS_LINE * border.a;
  color += outline * 0.55 * (1.0 - pinned);

  // The clamped rim is dark plating with a lit seam where the free membrane starts.
  vec3 plating = STEEL * (0.5 + 1.4 * diffuse) + vec3(0.5, 0.8, 1.0) * sheen * 0.12;
  plating += COOL * gridLines(vWorld.xz, 1.0, 0.016) * 0.05;
  color = mix(color, plating, pinned);
  color += COOL * (1.0 - smoothstep(0.0, 0.16, abs(edge.b))) * 1.1;

  // Where free membrane simply ends, at an open edge or a tear, the brink glows.
  float brink = (1.0 - smoothstep(0.0, 0.45, edge.r)) * (1.0 - pinned);
  color += HOT * brink * 1.4;

  if (uReticle.z > 0.0) {
    float d = distance(vWorld.xz, uReticle.xy);
    float pixel = fwidth(d);
    float ring = 1.0 - smoothstep(0.03, 0.03 + pixel, abs(d - uReticle.z));
    float core = 1.0 - smoothstep(0.0, uReticle.z, d);
    color += FLARE * (ring * (0.5 + 1.6 * uReticle.w) + core * core * uReticle.w * 0.35);
  }

  fragColor = vec4(color, 1.0);
}
