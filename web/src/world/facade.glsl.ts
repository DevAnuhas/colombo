import { GRAMMAR, SIGNS, SKIN, STREET, STYLE } from '../kit/styles'

const defines = [
  ...Object.entries(STYLE).map(([k, v]) => `#define S_${k.toUpperCase()} ${v}`),
  ...Object.entries(SKIN).map(([k, v]) => `#define K_${k.toUpperCase()} ${v}`),
].join('\n')
const pitches = Object.entries(GRAMMAR).map(([k, g]) => `style == ${k} ? ${g.pitch.toFixed(2)} : `).join('') + '3.0'

/**
 * Walls are flat quads; everything set back from them is traced here. For each opening the view ray is carried to
 * the glass (or to the reveal, if it hits that first), the sun is carried back out to see whether it gets in, and
 * behind clear glass a simple room is intersected. Metres throughout: x along the wall, y up, z into the building.
 */
export const FACADE = /* glsl */ `
${defines}
struct Opening { float hw; float y0; float y1; float depth; float spring; }; // spring < 0: square head
float within(Opening o, vec2 q) {
  float d = min(o.hw - abs(q.x), min(q.y - o.y0, o.y1 - q.y));
  return o.spring > 0.0 && q.y > o.spring ? min(d, o.hw - length(vec2(q.x, (q.y - o.spring) * o.hw / max(o.y1 - o.spring, 0.1)))) : d;
}
// Packaging and cloth: the printed reds, creams, mustards, navies and greens of a Pettah shop, never a full rainbow.
vec3 goodsTone(float k) {
  return k < 0.22 ? vec3(0.50, 0.10, 0.07) : k < 0.44 ? vec3(0.66, 0.58, 0.44) : k < 0.60 ? vec3(0.62, 0.40, 0.11) : k < 0.74 ? vec3(0.09, 0.15, 0.27) : k < 0.86 ? vec3(0.13, 0.22, 0.12) : vec3(0.36, 0.23, 0.13);
}
vec3 wallTone(float k) { return k < 0.34 ? vec3(0.62, 0.55, 0.44) : k < 0.67 ? vec3(0.44, 0.50, 0.52) : vec3(0.60, 0.42, 0.32); }

// Light coming back from a room seen through an opening at \`at\`, w wide and h high.
vec3 room(vec2 at, vec3 ray, float w, float h, float deep, float id, bool shop) {
  vec3 inv = 1.0 / vec3(ray.x > 0.0 ? max(ray.x, 1e-3) : min(ray.x, -1e-3), ray.y > 0.0 ? max(ray.y, 1e-3) : min(ray.y, -1e-3), ray.z);
  float tx = ((ray.x > 0.0 ? 0.5 * w : -0.5 * w) - at.x) * inv.x, ty = ((ray.y > 0.0 ? h : 0.0) - at.y) * inv.y, tz = deep * inv.z;
  float t = min(tx, min(ty, tz));
  vec3 p = vec3(at, 0.0) + ray * t;
  float r1 = hash12(vec2(id, 3.7)), r2 = hash12(vec2(id, 9.1));
  vec3 c = wallTone(r1);
  bool lit = r2 > (shop ? 0.18 : 0.86);
  if (t == ty) c = ray.y > 0.0 ? vec3(0.72, 0.70, 0.66) : mix(vec3(0.30, 0.22, 0.15), vec3(0.5, 0.48, 0.44), r2);
  else {
    vec2 s = t == tz ? p.xy : vec2(p.z, p.y);
    if (shop) { // shelves of goods
      // One trade a bay: a general store, a cloth merchant with hanging lengths, or a chemist with pale cartons.
      float trade = hash12(vec2(id, 17.3));
      bool cloth = trade > 0.45 && trade < 0.72, chemist = trade >= 0.72;
      float row = floor(s.y / 0.46), kindOf = hash12(vec2(row, id * 7.0)), wide = mix(0.09, 0.42, kindOf * kindOf);
      vec2 f = vec2(fract(s.x / wide + kindOf), fract(s.y / 0.46));
      float g = hash12(vec2(floor(s.x / wide + kindOf), row) + id * 7.0);
      // Stock is faced up in runs, so neighbours mostly match.
      vec3 goods = goodsTone(g > 0.7 ? fract(g * 7.7) : fract(kindOf * 5.1 + floor(s.x / 0.9) * 0.37)) * (0.7 + 0.45 * fract(g * 13.7));
      if (chemist) goods = mix(goods, vec3(0.74, 0.76, 0.74), 0.78);
      float high = 0.42 + 0.46 * fract(g * 5.3 + kindOf), item = step(0.08, f.y) * step(f.y, high) * step(0.07, f.x) * step(f.x, 0.95);
      vec3 behind = chemist ? vec3(0.42, 0.45, 0.44) : vec3(0.06, 0.048, 0.038);
      if (cloth) {
        float drop = floor(s.x / 0.34), k = hash12(vec2(drop, id * 3.0)), fold = 0.5 + 0.5 * sin(s.x * 55.0 + 3.0 * k);
        vec3 weave = goodsTone(k) * (0.55 + 0.6 * fold);
        weave = mix(weave, goodsTone(fract(k * 9.1)) * (0.55 + 0.6 * fold), step(abs(p.y - 0.62), 0.07)); // woven border
        c = p.y > 0.42 && p.y < 2.2 ? weave * smoothstep(0.0, 0.05, fract(s.x / 0.34)) : p.y < 2.24 ? behind : c * 0.6;
      } else if (p.y < 2.35) c = f.y < 0.08 ? (chemist ? vec3(0.6) : vec3(0.34, 0.25, 0.16)) : mix(behind, goods * (0.8 + 0.4 * f.x), item);
      else c *= 0.6;
    } else if (p.y < 0.4 + 1.4 * hash12(floor(s / 0.9) + id)) c *= 0.35;
  }
  float day = exp(-p.z * (shop ? 0.42 : 0.5)) * 0.30;
  vec3 lamp = shop ? vec3(1.05, 0.86, 0.60) * 0.40 : vec3(1.1, 0.72, 0.38) * 0.36;
  return c * (vec3(0.80, 0.90, 1.0) * day + (lit ? lamp : vec3(0.0)));
}

void grime(float u, float y, float top, float seed, float amount) {
  float streak = smoothstep(0.42, 0.78, fbm(vec2(u * 1.9 + seed * 3.1, y * 0.13)));
  float run = streak * (0.50 * exp(-max(top - y, 0.0) * 0.4) + 0.08) + 0.34 * exp(-max(y, 0.0) * 1.8) * (0.4 + noise(vec2(u, y) * 3.0));
  float patches = smoothstep(0.55, 0.8, fbm(vec2(u, y) * 0.22 + seed)) * 0.09;
  gAlbedo = mix(gAlbedo, vec3(0.13, 0.118, 0.095), clamp((run + patches) * amount, 0.0, 0.8));
}

void facade(int style, bool street) {
  vec3 N = normalize(vNormalW), T = vec3(-N.z, 0.0, N.x), V = normalize(vWorld - cameraPosition);
  vec3 ray = vec3(dot(V, T), V.y, max(-dot(V, N), 0.02)), sun = vec3(dot(SUN_DIR, T), SUN_DIR.y, dot(SUN_DIR, N));
  float u = vWall.x, len = vWall.y, y = vWorld.y, top = vWall.z, seed = vWall.w;
  float G = vTrait.x * 0.001, F = vTrait.y * 0.001;
  vec2 g = max(fwidth(vec2(u, y)), vec2(1e-4));
  float px = max(g.x, g.y);
  bool ground = y < G;
  float level = ground ? 0.0 : 1.0 + floor((y - G) / F), H = ground ? G : F, fy = ground ? y : y - G - (level - 1.0) * F;
  bool shopfront = street && ground && (style == S_SHOP || style == S_PLASTER || style == S_RIBBON || style == S_BALCONY);
  float pitch = shopfront ? 4.4 : ${pitches};
  float bays = max(1.0, floor(len / pitch + 0.5)), w = len / bays, bay = floor(u / w);
  vec2 q = vec2(u - (bay + 0.5) * w, fy);
  float id = hash12(vec2(bay + seed * 3.0, level + seed)), who = hash12(vec2(seed, 5.0));

  // The wall itself.
  vec2 wuv = vec2(u + seed * 0.7, y);
  float layer = style == S_SHED ? L_SHEET : style == S_RIBBON || style == S_BALCONY ? L_CONCRETE : L_PLASTER;
  Tex skin = tex(layer, wuv / (style == S_SHED ? 2.0 : 4.0));
  gAlbedo = vTint * skin.c * 1.12 * skin.ao;
  gRough = skin.r;
  gNormal = normalize(N + (T * skin.n.x + vec3(0.0, skin.n.y, 0.0)) * 0.6);
  if (style == S_SHED && y < 1.1) gAlbedo = vec3(0.42, 0.40, 0.36);

  Opening o = Opening(0.75, 0.9, 2.25, 0.2, -1.0);
  vec3 frameColor = vec3(0.72, 0.70, 0.66);
  float frameWidth = 0.055, mullions = 1.0;
  int kind = 0; // 0 window, 1 curtain wall, 2 shop, 3 arcade, 4 loggia, 5 closed shutter
  bool open = len > 1.7 && y < top - 0.25 && y > 0.0 && H > 2.2;
  if (style == S_PLASTER) { o = Opening(min(0.78, w * 0.32), 0.9, 2.28, 0.2, -1.0); frameColor = who < 0.4 ? vec3(0.10, 0.09, 0.08) : who < 0.7 ? vec3(0.23, 0.13, 0.07) : frameColor; }
  else if (style == S_GLASS) { o = Opening(w * 0.5 - 0.035, ground ? 0.1 : 0.0, H - 0.05, 0.07, -1.0); kind = 1; frameColor = vTint * 0.35; }
  else if (style == S_RIBBON) { o = Opening(w * 0.5 - 0.03, 0.95, H * 0.76, 0.32, -1.0); frameColor = vec3(0.09); }
  else if (style == S_SHOP) { o = Opening(min(0.6, w * 0.26), 0.7, 2.42, 0.24, -1.0); frameColor = who < 0.5 ? vec3(0.62, 0.58, 0.5) : vec3(0.2, 0.12, 0.07); if (id > 0.62) kind = 5; }
  else if (style == S_SHED) { o = Opening(w * 0.34, H * 0.68, H * 0.8, 0.12, -1.0); open = open && !ground || (open && top > 6.0 && len > 5.0); frameColor = vec3(0.2); }
  else if (style == S_COLONIAL) { o = Opening(min(0.66, w * 0.26), 0.76, H - 0.95, 0.42, H - 0.95 - 0.62); frameColor = who < 0.55 ? vec3(0.66, 0.63, 0.56) : vec3(0.10, 0.17, 0.12); mullions = 2.0; if (ground && !street) { o.y0 = 0.9; o.y1 = min(H - 0.9, 3.2); o.spring = o.y1 - 0.6; } }
  else if (style == S_BALCONY) { o = Opening(w * 0.5 - 0.22, 0.12, H - 0.42, 0.9, -1.0); kind = 4; frameColor = vec3(0.12); mullions = 2.0; }
  if (style == S_COLONIAL && ground && street && H > 3.4) { float hw = max(w * 0.5 - 0.42, 0.5); o = Opening(hw, 0.0, H - 0.85, 2.3, max(H - 0.85 - hw * 0.75, 1.6)); kind = 3; }
  if (shopfront && H > 2.9) { o = Opening(w * 0.5 - 0.2, 0.14, H - 1.05, 0.5, -1.0); kind = id > 0.78 ? 5 : 2; if (kind == 5) o.depth = 0.16; }

  float unit = max(px / max(o.hw, 0.3), g.y / max(o.y1 - o.y0, 0.3)), detail = 1.0 - smoothstep(0.3, 1.0, unit);
  float cover = open ? smoothstep(-0.5 * px, 0.5 * px, within(o, q)) : 0.0;
  float share = open ? clamp(2.0 * o.hw * (o.y1 - o.y0) / (w * H), 0.0, 1.0) : 0.0;
  float dirt = style == S_SHOP ? 1.0 : style == S_PLASTER ? 0.8 : style == S_COLONIAL || style == S_SHED ? 0.55 : style == S_RIBBON ? 0.45 : 0.25;
  if (open && kind != 1 && q.y < o.y0 && abs(q.x) < o.hw) gAlbedo *= 1.0 - 0.3 * dirt * exp(-(o.y0 - q.y) * 2.2) * noise(vec2(u * 7.0, seed)); // drips below sills
  grime(u, y, top, seed, dirt);
  if (style == S_SHOP && !ground && w > 2.5 && kind != 5 && open) { // louvred shutters folded back beside the window
    float s = abs(q.x) - o.hw - 0.04, leaf = band(s, 0.0, 0.5, px) * band(q.y, o.y0, o.y1, px) * step(0.45, who);
    vec3 paint = who < 0.65 ? vec3(0.07, 0.17, 0.13) : who < 0.82 ? vec3(0.09, 0.17, 0.26) : vec3(0.22, 0.12, 0.06);
    gAlbedo = mix(gAlbedo, paint * (0.7 + 0.5 * mix(0.5, step(0.4, fract(q.y * 11.0)), detail)), leaf * detail);
  }

  // Shade cast on the wall by the ledges that are only modelled close to the player.
  float beyond = smoothstep(200.0, 260.0, length(vWorld - cameraPosition));
  float ledge = style == S_RIBBON ? 0.5 : style == S_PLASTER || style == S_BALCONY ? 0.55 : style == S_COLONIAL ? 0.16 : 0.0;
  if (sun.z > 0.02 && ledge > 0.0 && !ground) {
    float drop = ledge * sun.y / sun.z, below = H * 0.76 - fy;
    gSun *= 1.0 - beyond * 0.75 * smoothstep(0.0, 0.1, below + 0.1) * (1.0 - smoothstep(drop, drop + 0.1, below)) * (style == S_PLASTER ? share * 2.4 : 1.0);
  }

  if (cover > 0.0 || (open && detail < 1.0)) {
    vec2 reach = ray.xy / ray.z * o.depth, h = q + reach;
    float lap = within(o, h);
    vec3 albedo, normal = N, glow = vec3(0.0);
    float rough = 0.85, metal = 0.0, ao = 1.0, lit = 1.0, spec = 0.6;
    if (lap < 0.0 && detail > 0.02) { // the side of the opening
      float side = abs(h.x) > o.hw && !(h.y < o.y0) ? 1.0 : 0.0;
      if (o.spring > 0.0 && h.y > o.spring) normal = -vec3(T * normalize(h - vec2(0.0, o.spring)).x + vec3(0.0, normalize(h - vec2(0.0, o.spring)).y, 0.0));
      else normal = side > 0.5 ? T * -sign(h.x) : vec3(0.0, h.y < o.y0 ? 1.0 : -1.0, 0.0);
      albedo = (kind == 1 ? vec3(0.1) : mix(vTint, vec3(0.7), 0.25)) * 0.86;
      float into = clamp(o.depth > 0.0 ? (side > 0.5 ? (o.hw - abs(q.x)) / max(abs(reach.x), 1e-3) : 0.5) : 0.0, 0.0, 1.0);
      ao = mix(0.9, 0.45, into);
      lit = kind >= 2 && kind != 5 ? 1.0 - into : 0.9;
    } else {
      vec2 s = h + (sun.z > 0.02 ? sun.xy / sun.z * o.depth : vec2(99.0));
      lit = smoothstep(-0.04, 0.06, within(o, s));
      ao = mix(0.8, 0.5, smoothstep(0.1, 1.2, o.depth)) * mix(0.75, 1.0, smoothstep(0.0, 0.5, min(lap, 0.5)));
      if (kind == 5) { // roller shutter or closed louvres
        float ribs = style == S_SHOP && !ground ? step(0.35, fract(h.y * 11.0)) : 0.5 + 0.5 * sin(h.y * 62.0);
        vec3 paint = id < 0.84 ? vec3(0.34, 0.36, 0.37) : id < 0.9 ? vec3(0.10, 0.22, 0.34) : id < 0.95 ? vec3(0.10, 0.25, 0.17) : vec3(0.36, 0.20, 0.10);
        albedo = paint * (0.62 + 0.5 * mix(0.5, ribs, detail * (1.0 - smoothstep(0.01, 0.05, px))));
        rough = 0.6;
      } else if (kind == 3) { // back wall of the arcade: doors and lit shops in deep shade
        float d = abs(fract(h.x / 2.2 + 0.5) - 0.5) * 2.2;
        bool door = d < 0.72 && h.y < 2.7;
        albedo = door ? vec3(0.05) : vTint * 0.62;
        ao = 0.34;
        lit = 0.0;
        glow = door ? room(vec2(h.x, h.y), ray, w, 3.0, 4.0, id * 57.0, id > 0.35) * 0.8 : albedo * vec3(0.10, 0.09, 0.075);
      } else {
        float edge = min(lap, abs(abs(h.x) - (mullions > 1.5 ? o.hw * 0.5 : o.hw)) + (mullions > 1.5 ? 0.0 : 9.0));
        edge = min(edge, mullions < 1.5 && kind != 1 && style != S_RIBBON ? abs(h.x) + 0.02 : 9.0);
        if (kind == 0 && style != S_RIBBON) edge = min(edge, abs(h.y - mix(o.y0, o.y1, 0.68)) + 0.015);
        if (kind == 2) edge = min(edge, abs(h.y - 2.3) + 0.015);
        float bar = 1.0 - smoothstep(frameWidth - px * 0.5, frameWidth + px * 0.5, edge);
        bool clear = kind == 0 || kind == 2 || kind == 4;
        float curtain = hash12(vec2(id * 91.0, 2.0)), spandrel = kind == 1 && !ground ? 1.0 - smoothstep(0.85 - g.y, 0.85 + g.y, h.y) : 0.0;
        // Every pane sits a hair out of plane, which is what breaks up reflections on real curtain walls.
        vec2 tilt = (vec2(hash12(vec2(bay, level) + seed), hash12(vec2(level, bay) + seed * 1.7)) - 0.5) * (kind == 1 ? 0.022 : 0.05) + (vec2(noise(h * 1.1 + id * 40.0), noise(h * 1.3 + 7.0 + id * 40.0)) - 0.5) * 0.012;
        normal = normalize(N + T * tilt.x + vec3(0.0, tilt.y, 0.0));
        float fresnel = 0.10 + 0.90 * pow(max(1.0 - ray.z, 0.0), 5.0);
        vec3 inside = vec3(0.0);
        if (detail > 0.02) {
          inside = room(h, ray, w, H - 0.2, kind == 2 ? 3.4 : 4.6, id * 57.0 + level, kind == 2);
          if (kind != 2 && curtain > 0.55) { // half-drawn curtains or blinds
            float drawn = curtain > 0.8 ? step(h.y, mix(o.y0, o.y1, 0.25 + curtain * 0.3)) : step(abs(h.x), o.hw * (curtain - 0.3));
            inside = mix(vec3(0.60, 0.57, 0.50) * (0.12 + 0.35 * lit), inside, drawn);
          }
        }
        if (kind == 1) {
          albedo = mix(vTint * 1.15, vTint * 0.62, spandrel);
          metal = 0.86; rough = mix(0.05, 0.16, spandrel); spec = 1.0; ao = 1.0;
          glow = inside * 0.32 * (1.0 - spandrel) * (1.0 - fresnel);
        } else {
          albedo = vec3(0.10, 0.12, 0.13); metal = 0.22; rough = 0.07; spec = 0.9;
          glow = mix(vec3(0.035, 0.036, 0.034), inside, detail) * (1.0 - fresnel);
          if (kind == 2) { metal = 0.1; glow *= 1.25; }
        }
        if (kind == 1) {
          Tex glass = tex(L_GLASS, vec2(u, y) / 16.0);
          albedo *= (0.89 + glass.c * 0.65) * glass.ao;
          normal = normalize(normal + (T * glass.n.x + vec3(0.0, glass.n.y, 0.0)) * 0.085);
          rough = mix(rough, glass.r, 0.15);
        }
        float occupied = step(id, kind == 2 ? 0.91 : 0.34);
        vec3 lamp = mix(vec3(0.35, 0.60, 1.0), vec3(1.0, 0.53, 0.21), step(0.28, curtain));
        glow = mix(glow, (inside * 0.70 + lamp * (0.14 + id * 0.89)) * occupied * (1.0 - spandrel), night);
        bar *= detail;
        albedo = mix(albedo, frameColor, bar); metal *= 1.0 - bar; rough = mix(rough, 0.5, bar); glow *= 1.0 - bar;
        normal = normalize(mix(normal, N, bar));
      }
    }
    float k = mix(share, cover, detail);
    gAlbedo = mix(gAlbedo, albedo, k);
    gNormal = normalize(mix(gNormal, normal, k));
    gRough = mix(gRough, rough, k);
    gMetal = metal * k;
    gGlow = glow * k;
    gAO = mix(1.0, ao, k);
    gSun *= mix(1.0, lit, k);
    gSpec = mix(0.5, spec, k);
  }
  // Streets are canyons: less sky reaches the lower walls, and none is mirrored there.
  float open_sky = smoothstep(-1.0, 22.0, y);
  gAO *= mix(0.62, 1.0, open_sky) * mix(0.55, 1.0, smoothstep(0.0, 1.8, y));
  gSpec *= mix(0.35, 1.0, open_sky);
}

/** Roofs, ledges, signs, kerbs, embankments: anything without windows. */
void skin(int code) {
  vec3 N = normalize(vNormalW);
  bool flat_ = abs(N.y) > 0.6;
  vec3 T = flat_ ? vec3(1.0, 0.0, 0.0) : normalize(vec3(-N.z, 0.0, N.x)), B = flat_ ? vec3(0.0, 0.0, 1.0) : cross(N, T) * sign(cross(N, T).y + 1e-4);
  vec2 uv = flat_ ? vWorld.xz : vec2(dot(vWorld, T), vWorld.y), at = vWall.xy;
  float seed = vWall.w, px = max(fwidth(at.x), fwidth(at.y));
  Tex t;
  if (code == K_TILE || code == K_SHEET) {
    t = tex(code == K_TILE ? L_TILE : L_SHEET, at / 2.0);
    if (!flat_ || length(N.xz) > 0.02) { T = normalize(vec3(-N.z, 0.0, N.x)); B = normalize(cross(N, T)); B *= sign(B.y); }
    else t = tex(L_SHEET, vWorld.xz / 2.0); // level canopies carry no roof coordinates
    gAlbedo = vTint * t.c * 1.2;
    gAlbedo = mix(gAlbedo, vec3(0.07, 0.068, 0.055), smoothstep(0.45, 0.8, fbm(at * 0.35 + seed)) * 0.5);
    gRough = t.r; gMetal = 0.0; gSpec = 0.6;
    gNormal = normalize(N + (T * t.n.x + B * t.n.y) * 0.9);
    return;
  }
  if (code == K_SIGN) {
    float n = vTrait.x;
    vec2 s = clamp(at / 10.0, 0.004, 0.996);
    gAlbedo = texture2D(tSigns, (vec2(mod(n, 4.0), ${(SIGNS.down - 1).toFixed(1)} - floor(n / 4.0)) + s) / vec2(4.0, ${SIGNS.down.toFixed(1)})).rgb * 0.92;
    gRough = 0.42; gSpec = 0.5; gNormal = N; gGlow = gAlbedo * (0.05 + night * 1.3);
    return;
  }
  if (code == K_AWNING) {
    float stripe = vTrait.x > 0.5 ? step(0.5, fract(at.x / 0.72)) : 0.0;
    gAlbedo = mix(vTint, vec3(0.80, 0.77, 0.68), stripe) * (0.8 + 0.3 * fbm(at * 1.4 + seed));
    gRough = 0.92; gNormal = N; gSpec = 0.2;
    gGlow = gAlbedo * vec3(1.0, 0.8, 0.56) * (N.y < 0.0 ? 0.22 : 0.0); // sun through the canvas
    return;
  }
  if (code == K_KERB) {
    float painted = step(0.2, fieldsAt(vWorld.xz).a), stripe = smoothstep(-px, px, abs(fract(at.x / 1.8) - 0.5) * 1.8 - 0.45);
    t = tex(L_CONCRETE, vec2(at.x, at.y) / 2.0);
    float worn = smoothstep(0.35, 0.7, fbm(vWorld.xz * 2.2));
    gAlbedo = mix(vec3(0.42, 0.40, 0.36), mix(vec3(0.035), vec3(0.74, 0.72, 0.66), stripe), painted * (0.86 - 0.45 * worn)) * t.c * 1.15;
    gRough = t.r; gNormal = normalize(N + vec3(t.n.x, 0.0, t.n.y) * 0.4); gAO = t.ao * (N.y > 0.5 ? 1.0 : 0.6);
    return;
  }
  if (code == K_WETSAND) {
    t = tex(L_SAND, vWorld.xz / 5.0);
    float wet = smoothstep(0.05, -0.55, vWorld.y);
    gAlbedo = t.c * mix(1.0, 0.42, wet); gRough = mix(0.94, 0.28, wet); gSpec = mix(0.3, 1.0, wet);
    gNormal = normalize(N + vec3(t.n.x, 0.0, t.n.y) * mix(0.7, 0.15, wet));
    return;
  }
  float layer = code == K_STONE ? L_STONE : code == K_CONCRETE || code == K_SLAB ? L_CONCRETE : L_PLASTER;
  t = tex(layer, code == K_STONE ? at / 3.0 : uv / 4.0);
  gAlbedo = vTint * t.c * (code == K_STONE ? 1.45 : 1.12);
  gRough = t.r;
  gNormal = normalize(N + (T * t.n.x + B * t.n.y) * 0.7);
  if (code == K_BLANK) grime(uv.x, vWorld.y, vWall.z, seed, 0.9);
  if (code == K_CONCRETE) gAlbedo *= 0.88 + 0.2 * fbm(uv * 0.6 + seed);
  if (code == K_SLAB) { // ponding stains, tar joints
    float pond = smoothstep(0.46, 0.7, fbm(vWorld.xz * 0.16 + seed));
    vec2 j = abs(fract(vWorld.xz / 5.0 + seed * 0.13) - 0.5) * 5.0;
    gAlbedo *= mix(0.86, 0.5, pond) * (1.0 - 0.25 * (1.0 - smoothstep(0.02, 0.05 + fwidth(vWorld.x), min(j.x, j.y))));
  }
  if (code == K_STONE) { float wet = 1.0 - smoothstep(-0.95, -0.35, vWorld.y); gAlbedo *= mix(1.0, 0.36, wet); gAlbedo = mix(gAlbedo, vec3(0.05, 0.075, 0.03), wet * 0.45); gRough = mix(gRough, 0.35, wet); }
  if (code == K_METAL || code == K_STEEL) { gAlbedo = vTint * (0.86 + 0.2 * t.h); gRough = code == K_STEEL ? 0.38 : 0.5; gMetal = code == K_STEEL ? 0.55 : 0.12; gNormal = N; gSpec = 0.8; }
  if (code == K_RAIL) { gAlbedo = N.y > 0.7 ? vec3(0.52, 0.50, 0.48) : vec3(0.20, 0.12, 0.08); gMetal = N.y > 0.7 ? 0.9 : 0.1; gRough = N.y > 0.7 ? 0.28 : 0.8; gNormal = N; gSpec = 0.8; }
  if (code == K_DARK) { gAlbedo = vec3(0.03); gRough = 0.8; }
  if (code == K_GLASS) { gAlbedo = vTint * 0.8; gMetal = 0.7; gRough = 0.08; gNormal = N; gSpec = 0.8; }
  if (code == K_CONDENSER) {
    vec2 c = at - vec2(0.3, 0.28);
    float r = length(c), grille = step(0.5, fract(r * 26.0)) * 0.5 + 0.25;
    gAlbedo = mix(gAlbedo, vec3(0.05) + 0.12 * grille, 1.0 - smoothstep(0.225 - px, 0.225 + px, r));
  }
  gAO = (N.y < -0.5 ? 0.5 : 1.0) * mix(0.65, 1.0, smoothstep(-1.0, 16.0, vWorld.y));
}

void surface() {
  int code = int(vClass + 0.5);
  if (code >= ${STREET}) facade(code - ${STREET}, true);
  else if (code < 20) facade(code, false);
  else skin(code);
}
`
