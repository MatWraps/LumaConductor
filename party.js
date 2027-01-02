// Street party looks: bold shapes with real black gaps, made for trees of about 15 strands and up.
// They move on the beat. b is beats since the clip started, already scaled by speed and direction.
// Wrapped looks use the angle around a 360 tree. Pictures use u, so the back of the tree repeats the front.
export const FIRST_PARTY = 128;
export const partyNames = [
  "Silk swirl", "Polka pop", "Lasso loops", "Zigzag ribbon", "Neon rain", "Sunburst gate",
  "Lantern twist", "Liquid marble", "Drifting hearts", "Twinkle tree", "Runway dashes",
  "Hyperhelix", "Rainbow surge", "Orbit ball", "Scissor beams", "Halo climb",
  "Note bloom",
];
export const isParty = (id) => id >= FIRST_PARTY && id < FIRST_PARTY + partyNames.length;
export const partyFields = {
  128: [["Swathes", 1, 5, 1, 3], ["Twist", -2, 2, 0.05, 0.7], ["Gap", 0, 0.7, 0.01, 0.3]],
  129: [["Hold", 1, 8, 1, 1], ["Rows", 3, 10, 1, 5], ["Dot size", 0.1, 0.48, 0.01, 0.42]],
  130: [["Loops", 2, 5, 1, 2], ["Draw beats", 1, 16, 1, 6]],
  131: [["Folds", 1, 8, 0.5, 3.5], ["Width", 0.1, 0.8, 0.01, 0.46], ["Beam", 0, 1, 1, 0], ["Draw beats", 1, 16, 1, 4]],
  132: [["Length", 0.1, 0.8, 0.01, 0.42], ["Bands", 0, 1, 1, 1]],
  133: [["Rays", 3, 12, 1, 4], ["Gate", 0, 2, 1, 1], ["Origin Y", 0, 1, 0.01, 0.46]],
  134: [["Lanterns", 1, 6, 0.5, 3], ["Garlands", 0, 1, 1, 1]],
  135: [["Darkness", 0, 1, 0.01, 0.45], ["Scale", 0.4, 3, 0.05, 1]],
  136: [["Hearts", 1, 8, 1, 2], ["Size", 0.2, 1.2, 0.01, 0.9]],
  137: [["Grow beats", 0, 16, 1, 2], ["Twinkle", 0, 1, 0.01, 0.6]],
  138: [["Dashes", 1, 6, 1, 2], ["Length", 0.05, 0.6, 0.01, 0.26]],
  139: [["Wraps", 0.2, 4, 0.1, 1.4], ["Spacing", 0.05, 0.5, 0.01, 0.26], ["Kick pulse", 0, 1, 0.05, 0], ["White", 0, 1, 0.05, 1]],
  140: [["Climb beats", 1, 8, 1, 2], ["Height", 0.1, 0.5, 0.01, 0.3], ["Fold", 0, 0.5, 0.01, 0.2]],
  141: [["Turn beats", 2, 32, 1, 8], ["Size", 0.1, 0.45, 0.01, 0.25], ["Sparks", 0, 1, 0.05, 0.6]],
  142: [["Cross beats", 2, 16, 1, 8], ["Width", 0.08, 0.5, 0.01, 0.32]],
  144: [["Height", 0, 1, 0.01, 0.5], ["Size", 0.04, 0.5, 0.01, 0.18], ["Tilt", -0.3, 0.3, 0.01, 0.06], ["Ripple", 0, 1, 0.05, 0.6]],
  143: [["Halos", 1, 4, 1, 2], ["Climb beats", 1, 16, 1, 4], ["Tilt", 0, 0.4, 0.01, 0.14], ["Width", 0.03, 0.2, 0.01, 0.1]],
};

const TAU = 2 * Math.PI, { abs, sin, cos, floor, hypot, max, min } = Math;
const frac = (x) => x - floor(x), sat = (x) => min(1, max(0, x));
const hash = (n) => frac(sin(n * 91.7 + 17.3) * 43758.5453);
const edge = (d, soft) => sat(d / soft + 0.5); // 0 outside, 1 inside, with a narrow soft rim
const glow = (d, w) => sat(1 - abs(d) / w);
const wheel = (n) => (((n % 4) + 4) % 4) / 4; // one pure palette color

// The lasso is the same for every light, so each frame's rope is worked out once.
const ROWS = 24;
let rope = { key: "" };
function lasso(b, loops, draw) {
  const key = b + "|" + loops + "|" + draw;
  if (rope.key === key) return rope;
  // While one rope lets go from its tail, the next one is already being drawn.
  const age = abs(b) / draw, now = floor(age), rows = Array.from({ length: ROWS }, () => []);
  for (const turn of now ? [now - 1, now] : [now]) {
    const at = age - turn, from = sat(at - 1), to = sat(at * 0.9 + 0.1), spin = b * 0.11 + turn * 1.7;
    for (let i = 0; i < 64; i++) {
      const s = i / 64;
      if (s < from || s > to) continue;
      const a = s * TAU;
      const x = 0.58 * cos(a + spin) + 0.36 * cos(a * loops - spin), y = 0.5 + 0.28 * sin(a + spin) + 0.17 * sin(a * loops - spin);
      // Each light only looks at the dots near its own height.
      for (let r = max(0, floor((y - 0.05) * ROWS)); r <= min(ROWS - 1, floor((y + 0.05) * ROWS)); r++) rows[r].push(x, y, turn);
    }
  }
  return (rope = { key, rows });
}

export function party(id, p, { flat, round, b, line, rank = 0, rate = 1, kick = 0, few = false, o = {} }) {
  const x = flat ? p.X * 2 - 1 : p.u, y = flat ? p.Y : p.v, seed = p.seed;
  const lane = round ? p.az : (x + 1) * 0.25; // a flat tree shows the front half of the turn
  let k = 0, lum = 0, white = 0;
  switch (id) {
    case 128: {
      // Three wide cloths twist one way, then unwind and twist back.
      const n = o.Swathes ?? 3, gap = o.Gap ?? 0.3, twist = (o.Twist ?? 0.7) * sin((b * TAU) / 16);
      const q = (lane + twist * (y - 0.15) + b / 16) * n, f = frac(q), wide = 1 - gap;
      const cloth = edge(f, 0.05) * edge(wide - f, 0.05);
      k = wheel(round ? ((floor(q) % n) + n) % n : floor(q));
      lum = cloth * (0.74 + 0.26 * cos((f / wide) * TAU * 1.5));
      white = 0.5 * glow(f - wide * 0.12, 0.05);
      break;
    }
    case 129: {
      // A solid tree with round holes. New color on the beat; one beat in eight is dots only.
      // rate is the most beats this clip covers in 0.4 s. Fast songs hold each color longer, so it never turns into flashing.
      const step = floor(b / max(o.Hold ?? 1, Math.ceil(rate - 0.02))), rows = o.Rows ?? 5, across = 5;
      const row = floor(y * rows), cx = frac(lane * across + (row & 1) * 0.5 + b * 0.03) - 0.5, cy = frac(y * rows) - 0.5;
      const d = hypot(cx, cy), size = (o["Dot size"] ?? 0.42) * (1 - 0.16 * (1 - frac(b)) ** 2), dotsOnly = ((step % 8) + 8) % 8 === 7;
      k = wheel(step);
      lum = (dotsOnly ? edge(size - d, 0.12) : edge(d - size, 0.12)) * 0.9;
      white = dotsOnly ? 0.35 * edge(size * 0.5 - d, 0.2) : glow(d - size, 0.09) * sat((sin(seed * 60 + b * 1.6) - 0.55) * 3);
      break;
    }
    case 130: {
      // A dotted rope draws loops, then lets go from the tail.
      const dots = lasso(b, o.Loops ?? 2, o["Draw beats"] ?? 6).rows[min(ROWS - 1, max(0, floor(y * ROWS)))];
      let near = 9;
      for (let i = 0; i < dots.length; i += 3) {
        const dx = (x - dots[i]) / 0.19, dy = (y - dots[i + 1]) / 0.032;
        if (dy > -1.5 && dy < 1.5 && dx > -1.5 && dx < 1.5) { const d = hypot(dx, dy); if (d < near) { near = d; k = wheel(dots[i + 2]); } }
      }
      lum = sat(1.45 - near);
      white = 0.3 * sat(0.5 - near) + 0.5 * sat((sin(seed * 80 + b * 0.9) - 0.985) * 40);
      break;
    }
    case 131: {
      // A two-color ribbon unrolls from the top while a beam swings behind it.
      const folds = o.Folds ?? 3.5, draw = o["Draw beats"] ?? 4, age = abs(b) % (draw * 4), down = 1 - y;
      const z = y * folds + b * 0.06, half = frac(z), zig = half < 0.5 ? half * 4 - 1 : 3 - half * 4;
      const shown = edge(age / draw - down, 0.03) * edge(down - (age / draw - 3), 0.03);
      const ribbon = edge((o.Width ?? 0.46) - abs(x * 1.05 - zig), 0.1) * shown;
      k = half < 0.5 ? 0 : 0.25;
      lum = ribbon * (0.78 + 0.22 * zig * (half < 0.5 ? 1 : -1));
      if (o.Beam ?? 0) {
        const ray = edge(0.13 - abs(x - 0.95 * sin((b * TAU) / 8)), 0.08) * (1 - ribbon);
        if (ray > lum) { lum = ray * 0.9; k = 0.5; }
      }
      break;
    }
    case 132: {
      // Neon dashes fall down the strands. Two bands of color slide through each other.
      const col = floor((round ? lane : lane * 2) * (round ? 32 : 16)), h = hash(col);
      const z = frac(y * 2.3 + b * (0.22 + 0.2 * hash(col + 50)) + h * 9), long = o.Length ?? 0.42;
      k = h < 0.5 ? 0 : 0.25;
      lum = edge(z, 0.06) * edge(long - z, 0.06) * 0.95;
      white = 0.55 * glow(z - 0.06, 0.06) * lum;
      if (o.Bands ?? 1) {
        const high = 0.5 + 0.44 * cos((b * TAU) / 8), a = edge(0.055 - abs(y - high), 0.02), c = edge(0.055 - abs(1 - y - high), 0.02);
        if (max(a, c) > 0.05) { k = a > c ? 0.5 : 0.75; lum = max(a, c, lum * (1 - max(a, c))); white *= 1 - max(a, c); }
      }
      break;
    }
    case 133: {
      // A turning sunburst behind doors that open and shut. Gate 2 makes the doors jump apart on each bass drum kick.
      const rays = o.Rays ?? 4, dy = (y - (o["Origin Y"] ?? 0.46)) * 2.3, r = hypot(x, dy);
      const gate = o.Gate ?? 1, open = gate >= 1.5 ? 0.1 + 0.36 * kick : gate >= 0.5 ? 0.06 + 0.4 * abs(sin((b * Math.PI) / 8)) ** 0.7 : 2;
      const f = frac((Math.atan2(x, dy) / TAU) * rays + b / 8), inside = edge(open - abs(y - (o["Origin Y"] ?? 0.46)), 0.02);
      k = f < 0.5 ? 0 : 0.25;
      lum = inside * max(edge(0.155 - abs(f - 0.25), 0.05), edge(0.155 - abs(f - 0.75), 0.05));
      white = 0.8 * glow(abs(y - (o["Origin Y"] ?? 0.46)) - open, 0.022) + 0.6 * inside * sat(1 - r * 5);
      break;
    }
    case 134: {
      // Paper lanterns pinch and swell in a column, with two garlands crossing in front.
      const z = y * (o.Lanterns ?? 3) - b / 8, body = abs(cos(z * Math.PI)), lean = 0.22 * sin(z * Math.PI * 2);
      const side = abs(x - lean) / max(0.02, body * 0.82);
      k = wheel(floor(z + 0.5));
      lum = edge(1 - side, 0.16) * sat(body * 5) * (0.62 + 0.38 * cos(side * 2.2));
      if (o.Garlands ?? 1) {
        const s = 0.88 * sin((y * 1.25 + b / 16) * TAU), g = max(glow(x - s, 0.15), glow(x + s, 0.15)) * (frac(y * 26) < 0.6 ? 1 : 0.15);
        lum *= 1 - 0.8 * g;
        white = 0.75 * g;
      }
      break;
    }
    case 135: {
      // Ink in water: folded waves with the thin parts left black.
      const a = lane * TAU, s = o.Scale ?? 1, t = b * 0.16;
      const warp = sin(a + y * 4.1 * s + t * 1.3) * 0.9 + sin(2 * a - y * 6.7 * s - t) * 0.5;
      const ink = sin(y * 7.3 * s + warp * 1.7 - t * 2) + 0.6 * sin(3 * a + y * 11 * s + warp * 2.1 + t) + 0.35 * sin(y * 23 * s - warp * 3 + a);
      k = frac(0.5 * y + 0.06 * warp - t * 0.14);
      lum = sat((ink + 0.95 - 1.9 * (o.Darkness ?? 0.45)) * 1.1);
      white = 0.5 * sat(ink - 1.15);
      break;
    }
    case 136: {
      // Heart outlines float up at their own pace.
      const n = o.Hearts ?? 2, size = o.Size ?? 0.9;
      for (let i = 0; i < n; i++) {
        const rise = frac(b * (0.035 + 0.02 * hash(i + 4)) + i / n), cx = (0.62 - 0.45 * min(1, size)) * sin(i * 2.4 + b * 0.05), s = size * (0.75 + 0.5 * hash(i + 20));
        const room = s * 0.63, cy = rise * (1 + 2 * room) - room, // starts and ends fully out of sight
           hx = (x - cx) / s, hy = ((y - cy) * 2.6) / s;
        if (abs(hx) > 1.5 || abs(hy) > 1.6) continue;
        const shape = hypot(hx, hy - 0.72 * Math.sqrt(abs(hx)) + 0.1), rim = sat(1.5 - abs(shape - 0.85) / 0.17);
        if (rim > lum) { lum = rim; k = wheel(i); }
      }
      white = 0.75 * sat((sin(seed * 90 + b * 0.8) - 0.985) * 50);
      break;
    }
    case 137: {
      // A full Christmas tree: body color, a lighter crown and slow white twinkles. It grows from the ground.
      const grow = o["Grow beats"] ?? 2, shown = grow ? edge((abs(b) / grow) * 1.06 - y, 0.05) : 1;
      const spark = sat((sin(seed * 70 + b * (0.5 + 0.5 * hash(seed * 40))) - 1 + 0.13 * (o.Twinkle ?? 0.6)) * 14);
      k = 0.25 * sat((y - 0.55) * 1.8);
      lum = shown * (0.6 + 0.14 * sin(y * 5 - b * 0.4));
      white = shown * spark;
      break;
    }
    case 138: {
      // Short dashes race along each prop, and neighbors run opposite ways.
      const along = flat ? line : lane * (round ? 1 : 2), n = o.Dashes ?? 2, way = rank % 2 ? -1 : 1;
      const z = along * n - (way * b) / 4, f = frac(z), long = o.Length ?? 0.26, head = way * (1 / b < 0 ? -1 : 1) > 0 ? long - f : f; // 1 / b also tells -0 from 0, so the first frame is right
      k = wheel((round ? ((floor(z) % n) + n) % n : floor(z)) + rank);
      lum = edge(f, 0.04) * edge(long - f, 0.04);
      white = 0.6 * glow(head - 0.03, 0.05) * lum;
      break;
    }
    case 139: {
      // Two wide ribbons wind up the tree in opposite directions and cross in white.
      const turn = 2 * (round ? lane : lane * 2) + b * 0.57, wraps = y * (o.Wraps ?? 1.4), w = (o.Spacing ?? 0.26) * (1 + 0.5 * (o["Kick pulse"] ?? 0) * kick);
      const up = glow(frac(turn + wraps + 0.5) - 0.5, w), down = glow(frac(turn - wraps + 0.5) - 0.5, w);
      k = (up > down ? 0.1 : 0.67) + y * 0.23;
      lum = up + down;
      white = up * down * (o.White ?? 1);
      break;
    }
    case 140: {
      // A thick wave of every color jumps up the tree, black above and below.
      const tall = o.Height ?? 0.3, fold = o.Fold ?? 0.2, f = frac(b / (o["Climb beats"] ?? 2)), far = tall + fold / 2 + 0.03;
      const d = y - ((1 + 2 * far) * (1 - (1 - f) ** 1.15) - far) + fold * (0.5 - abs(x)); // the middle of the crest dips
      k = 0.75 * sat(0.5 + d / (2 * tall));
      lum = edge(tall - abs(d), 0.05);
      white = 0.3 * glow(d - tall + 0.04, 0.05);
      break;
    }
    case 141: {
      // Two big balls circle the tree, so one is always in front. They swell on the beat.
      const size = (o.Size ?? 0.25) * (1 + 0.25 * (1 - frac(abs(b))) ** 3), at = lane - b / (o["Turn beats"] ?? 8);
      for (let i = 0; i < 2; i++) {
        const r = hypot((frac(at + i / 2) - 0.5) * 2.2, y - 0.5 - 0.14 * sin((b * TAU) / 16 + i * Math.PI)), ball = edge(size - r, 0.05);
        if (ball > lum) { lum = ball * (1 - 0.3 * (r / size) ** 2); k = i / 2; }
      }
      const col = floor((round ? lane : lane * 2) * (round ? 32 : 16)), z = y * 7 + b * 0.5 + hash(col) * 9;
      const spark = (o.Sparks ?? 0.6) * (1 - sat(lum * 3)) * (hash(col * 7 + floor(z)) > 0.62 ? edge(0.3 - frac(z), 0.1) * edge(frac(z), 0.1) : 0);
      if (spark > lum) { lum = spark; k = hash(col + floor(z) * 3) < 0.5 ? 0.25 : 0.75; }
      break;
    }
    case 142: {
      // Two bold blades open from the middle to the edges, cross and come back.
      const s = 0.82 * sin((b * TAU) / (o["Cross beats"] ?? 8)), one = abs(x - s), two = abs(x + s), w = o.Width ?? 0.32;
      k = 0.5 * sat(0.5 + (one - two) / 0.3); // the colors melt together where the blades cross
      lum = edge(w - min(one, two), 0.08) * (0.8 + 0.2 * cos(b * TAU));
      white = 0.35 * glow(min(one, two), 0.1);
      break;
    }
    case 144: {
      // One note. A band lights where the note sits and ripples run out from it, like a plucked string.
      const size = o.Size ?? 0.18, age = abs(b), off = abs((flat ? line : y) - (o.Height ?? 0.5) - (flat ? 0 : o.Tilt ?? 0.06) * sin(lane * TAU)), wide = size * (0.6 + 0.4 * sat(age * 5));
      const wave = (o.Ripple ?? 0.6) * glow(off - size - age * 0.5, 0.05) * Math.exp(-age * 1.1);
      const band = edge(wide - off, 0.05) * (1 - 0.35 * sat(off / size));
      k = 0.25 * sat(off / size) + (0.5 - 0.25 * sat(off / size)) * sat(0.5 + (wave - band) * 2);
      lum = max(band, wave);
      white = 0.45 * band * glow(off, size * 0.5) * Math.exp(-age * 3);
      break;
    }
    case 143: {
      // Thick tilted halos climb the tree while the tilt turns.
      const n = o.Halos ?? 2, q = (y - b / (o["Climb beats"] ?? 4) - (o.Tilt ?? 0.14) * sin((lane + b / 4) * TAU)) * n, d = abs(frac(q + 0.5) - 0.5) / n;
      k = wheel(floor(q + 0.5));
      lum = edge((o.Width ?? 0.1) - d, 0.04);
      white = 0.35 * glow(d, 0.03);
      break;
    }
  }
  // A prop with only a few lights can fall between the shapes, so it keeps a faint glow. Others get real black.
  return [k, few ? lum + 0.02 : lum, white];
}
