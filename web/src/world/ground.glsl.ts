/**
 * Ground classes: 10 road, 11 rail, 12 path, 13 pavement, 14 sand, 15 grass, 16 land, 20 lane paint.
 * The distance fields tell each point how far it is from walls, from the kerb and from the water.
 */
export const GROUND = /* glsl */ `
/** The same surface at two scales, so the tiling never shows as a grid. */
Tex wide(float layer, vec2 p, float size) {
  Tex a = tex(layer, p / size), b = tex(layer, vec2(p.x * 0.94 + p.y * 0.34, p.y * 0.94 - p.x * 0.34) / (size * 4.3));
  float far = smoothstep(18.0, 130.0, length(vWorld - cameraPosition));
  a.c = mix(a.c, sqrt(a.c * b.c), 0.45) * mix(1.0, 1.04, far);
  a.n = mix(a.n, b.n, 0.3) * (1.0 - far * 0.7);
  return a;
}
void surface() {
  int kind = int(vClass + 0.5);
  vec2 p = vWorld.xz;
  vec4 f = fieldsAt(p);
  float wall = f.r * 6.4, road = f.g * 12.75 - 4.0, sea = f.b * 25.5 - 8.0, ruled = f.a;
  float out_ = outside(p);
  if (out_ > 0.0) road = 1.65; // no distance fields out there: an even carriageway
  float px = max(fwidth(p.x), fwidth(p.y)), broad = fbm(p * 0.023), mid = fbm(p * 0.17 + 9.0);
  Tex t;
  float bump = 0.8;
  if (kind == 10 || kind == 20) {
    t = wide(L_ASPHALT, p, 4.0);
    gAlbedo = t.c * mix(0.82, 1.12, broad);
    gRough = t.r;
    // Repairs: rectangles of newer, darker mix with a bitumen seam.
    vec2 cell = floor(p / vec2(13.0, 9.0)), q = fract(p / vec2(13.0, 9.0)) * vec2(13.0, 9.0);
    float r = hash12(cell + 3.0);
    vec2 size = vec2(1.6 + 5.0 * hash12(cell + 7.0), 1.2 + 2.6 * hash12(cell + 11.0)), e = size * 0.5 - abs(q - vec2(6.5, 4.5));
    float patch_ = r > 0.72 ? smoothstep(0.0, 0.05 + px, min(e.x, e.y)) : 0.0;
    gAlbedo *= 1.0 - patch_ * 0.26;
    gAlbedo *= 1.0 - 0.4 * (r > 0.72 ? 1.0 - smoothstep(0.03, 0.07 + px, abs(min(e.x, e.y))) : 0.0);
    // Tyres polish two tracks in every lane and drip oil between them.
    float lane = mod(max(road, 0.0), 3.3), used = step(out_, 0.0) * smoothstep(0.5, 1.4, road) * (0.45 + 0.8 * mid);
    float tracks = exp(-pow((lane - 0.95) / 0.34, 2.0)) + exp(-pow((lane - 2.35) / 0.34, 2.0)), oil = exp(-pow((lane - 1.65) / 0.3, 2.0));
    gAlbedo *= 1.0 + 0.17 * tracks * used - 0.3 * oil * used;
    gRough -= 0.2 * tracks * used + 0.12 * oil * used;
    // Dust, grit and leaves collect along the kerb.
    float gutter = (1.0 - smoothstep(0.05, 1.0, road)) * (0.35 + 0.8 * mid);
    gAlbedo = mix(gAlbedo, vec3(0.27, 0.22, 0.155), clamp(gutter, 0.0, 1.0) * 0.6);
    // Cast-iron covers.
    vec2 m = floor(p / 23.0), c = (vec2(hash12(m + 1.0), hash12(m + 5.0)) * 0.6 + 0.2) * 23.0;
    float d = length(p - m * 23.0 - c);
    if (road > 1.2) { gAlbedo = mix(gAlbedo, vec3(0.055, 0.05, 0.045) * (1.0 + step(0.5, fract(d * 14.0))), 1.0 - smoothstep(0.33, 0.35 + px, d)); gAlbedo *= 1.0 - 0.5 * band(d, 0.35, 0.41, px); }
    float wear = smoothstep(0.30, 0.62, t.h * 0.5 + noise(p * 2.3) * 0.5 + 0.08 - tracks * 0.12);
    float line = kind == 20 ? 1.0 : ruled * band(road, 0.36, 0.48, px * 0.5);
    gAlbedo = mix(gAlbedo, vec3(0.68, 0.66, 0.58) * (0.8 + 0.3 * t.h), line * (0.35 + 0.6 * wear));
    gSpec = 0.55; bump = 0.9;
  } else if (kind == 11) {
    t = wide(L_GRAVEL, p, 2.6);
    gAlbedo = t.c * mix(vec3(0.78, 0.68, 0.58), vec3(1.0), broad); gRough = t.r; bump = 1.2;
  } else if (kind == 12 || kind == 13) {
    t = wide(L_PAVING, p, kind == 12 ? 2.6 : 3.0);
    gAlbedo = t.c * (kind == 12 ? vec3(1.06, 0.94, 0.80) : vec3(0.96, 0.95, 0.93)) * mix(0.8, 1.12, broad);
    gAlbedo = mix(gAlbedo, vec3(0.20, 0.165, 0.12), smoothstep(0.5, 0.8, mid) * 0.35);
    gRough = t.r; gSpec = 0.5;
  } else if (kind == 14) {
    t = wide(L_SAND, p, 5.0);
    float wet = smoothstep(-3.2, -0.2, sea + 0.8 * (mid - 0.5));
    gAlbedo = t.c * mix(1.0, 0.62, wet); gRough = mix(t.r, 0.6, wet); bump = 0.9;
  } else if (kind == 15) {
    t = wide(L_GRASS, p, 3.4);
    Tex soil = tex(L_EARTH, p / 6.0);
    vec3 turf = t.c * mix(vec3(0.86, 1.02, 0.62), vec3(1.42, 1.22, 0.78), smoothstep(0.36, 0.68, broad)) * 1.12;
    // Worn through where people walk: along the edges and in scattered bald spots.
    float worn = smoothstep(0.55, 0.86, mid + 0.22 * (1.0 - smoothstep(0.0, 3.2, -road)) + 0.18 * (broad - 0.5) - 0.18 * (t.h - 0.5));
    gAlbedo = mix(turf, soil.c * vec3(1.02, 0.94, 0.8), worn * 0.8);
    gRough = mix(t.r, soil.r, worn); t.n = mix(t.n, soil.n, worn); bump = 1.1; gSpec = 0.35;
  } else {
    t = wide(L_EARTH, p, 6.0);
    Tex slab = tex(L_CONCRETE, p / 4.0);
    // Most plots are paved close to the house and give way to beaten earth.
    float yard = smoothstep(0.44, 0.60, 0.62 * noise(p * 0.045 + 31.0) + 0.45 * (1.0 - smoothstep(0.4, 4.6, wall)) + 0.18 * (mid - 0.5));
    gAlbedo = mix(t.c * mix(0.86, 1.1, broad), slab.c * vec3(0.50, 0.475, 0.43) * mix(0.8, 1.1, mid), yard);
    gRough = mix(t.r, slab.r, yard); t.n = mix(t.n, slab.n, yard); gSpec = 0.4;
    // Nothing stays bare for long in the monsoon belt: open corners grow over.
    Tex turf = wide(L_GRASS, p, 3.4);
    float wild = smoothstep(0.44, 0.62, broad + 0.22 * (mid - 0.5) + 0.16 * smoothstep(1.5, 6.0, wall) - 0.35 * yard);
    gAlbedo = mix(gAlbedo, turf.c * mix(vec3(0.9, 1.0, 0.62), vec3(1.4, 1.2, 0.8), mid) * 1.05, wild * 0.9);
    gRough = mix(gRough, turf.r, wild); t.n = mix(t.n, turf.n, wild);
    // Past the last modelled houses the city goes on as a patchwork of roofs and tree crowns, as seen from the air.
    float town = smoothstep(30.0, 500.0, out_);
    if (town > 0.0) {
      vec2 plot = floor(p / 15.0), in_ = fract(p / 15.0) - 0.5;
      float r = hash12(plot + 0.5), s = hash12(plot + 17.0), far = smoothstep(4.0, 22.0, px);
      float crowns = smoothstep(0.40, 0.58, fbm(p * 0.006 + 5.0) * 0.75 + noise(p * 0.09) * 0.32);
      vec3 roof = r < 0.3 ? vec3(0.30, 0.135, 0.085) : r < 0.62 ? vec3(0.36, 0.35, 0.33) : r < 0.82 ? vec3(0.23, 0.27, 0.29) : vec3(0.46, 0.43, 0.37);
      float house = step(max(abs(in_.x) / (0.24 + 0.16 * s), abs(in_.y) / (0.40 - 0.14 * s)), 1.0);
      vec3 yard_ = mix(vec3(0.19, 0.165, 0.12), vec3(0.075, 0.105, 0.04), noise(p * 0.21));
      vec3 mosaic = mix(mix(yard_, roof * (0.8 + 0.4 * s), house), vec3(0.23, 0.20, 0.155), far);
      mosaic = mix(mosaic, vec3(0.05, 0.078, 0.028) * (0.7 + 0.7 * noise(p * 0.24)), crowns * 0.9);
      gAlbedo = mix(gAlbedo, mosaic, town * mix(0.55, 1.0, smoothstep(900.0, 1500.0, out_)));
      gRough = mix(gRough, 0.95, town);
    }
  }
  gNormal = normalize(vec3(t.n.x * bump, 1.0, t.n.y * bump));
  // Contact shade where buildings meet the ground, plus dirt that the broom never reaches.
  float corner = clamp(wall / 3.4, 0.0, 1.0), shade = pow(corner, 0.6);
  gAO = mix(0.34, 1.0, shade) * mix(1.0, t.ao, 0.7);
  gAlbedo *= mix(0.62, 1.0, smoothstep(0.0, 0.34, corner));
}
`
