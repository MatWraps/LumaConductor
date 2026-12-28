// Use height and angular position rather than pixel order, including folded strands.
// Projected motifs use u on both faces so the rear pixels reinforce the silhouette.
const TAU = 2 * Math.PI;
const { abs, sin, cos, max, min, floor, hypot } = Math;
const frac = (x) => x - floor(x);
const tri = (x) => abs(frac(x) * 2 - 1);
const sat = (x) => min(1, max(0, x));
const glow = (d, w) => sat(1 - abs(d) / w);
const stripe = (d, w) => glow(frac(d + 0.5) - 0.5, w);
const fill = (d, w) => sat((w - abs(d)) / 0.018 + 0.5);
const megaNames = [
  "Globe flurry",
  "Frost switchback",
  "Comet trails",
  "Velvet cutouts",
  "Orbiting embers",
  "Crystal rosette",
  "Ribbon cascade",
  "Skating skirt",
  "Northern lace",
  "Snowbell tiers",
];
function megaPattern(id, p, round, t) {
  const x = p.u,
    y = p.v,
    u = round ? p.az : (x + 1) / 2;
  const a = u * TAU,
    side = abs(x);
  const cycle = t * 0.125,
    turn = TAU * cycle;
  const twinkle = sin(TAU * (p.seed * 13 + t * (0.28 + p.seed * 0.35)));
  const glint = sat((twinkle - 0.86) * 7) * sat((p.seed - 0.64) * 6);
  let k = cycle,
    lum = 0.008,
    white = 0;
  switch (id) {
    case 74: {
      // Two luminous rims open out to reveal a drifting snow field.
      const spread = 0.09 + 0.28 * (0.5 - 0.5 * cos(turn));
      const d = abs(y - 0.5) - spread - 0.032 * sin(a * 2 + turn);
      const rim = fill(d, 0.063),
        middle = sat(-d * 15);
      const snow = stripe(y * 1.7 + t * 0.31 + sin(11 * a) * 3, 0.095);
      k = cycle + u * 0.22 + (y > 0.5 ? 0 : 0.42);
      lum += rim * 0.93 + 0.18 * glow(d, 0.15) + middle * (0.11 + glint);
      white = 0.82 * glow(d, 0.036) + middle * (glint + 0.73 * snow);
      break;
    }
    case 75: {
      // Contrasting chevrons meet, then travel in opposite directions.
      const fold = tri(2 * u + cycle);
      const z = 2.65 * y + 0.74 * fold - t * 0.3;
      const band = stripe(z, 0.27);
      k = 0.24 * floor(z + 0.5) + 0.1 * u + cycle;
      lum += 0.96 * band + 0.25 * stripe(z - 0.32, 0.085);
      white = 0.9 * stripe(z - 0.08, 0.13) + 0.36 * stripe(z + 0.2, 0.036);
      break;
    }
    case 76: {
      // Three staggered points climb through open space with tapering tails.
      for(let i=0;i<3;i++){
        const rise=frac(t*.18+i/3);
        const head=1.58*rise-.06;
        const trail=head-y;
        const center=i/3+.13*sin(turn+i*2+y*3)+cycle*.4;
        const width=.024+.042*sat(1-trail/.48);
        const beam=stripe(u-center,width)*sat(1-trail/.48)*sat(1+trail*20);
        if(beam>lum){
          lum=beam;
          k=.08+i*.32+.24*trail;
          white=.94*beam*glow(trail,.065);
        }
      }
      break;
    }
    case 77: {
      // High contrast spade-shaped windows cut through a field of solid color.
      const dy = frac(y * 2.15 - cycle) - 0.5;
      const dx = x - 0.36 * sin(turn + floor(y * 2.15 - cycle) * Math.PI);
      const radius = 0.58 + 0.09 * cos(turn * 2);
      const hole =
        Math.pow(abs(dx) * 1.55, 0.75) +
        Math.pow(abs(dy) * 2.7, 0.75) -
        radius * 1.52;
      k = floor(t * 0.25) * 0.25 + 0.025 * y;
      lum += sat(hole * 8) * (0.81 + 0.16 * cos(a * 6 - turn));
      white = 0.4 * glow(hole - 0.09, 0.06);
      break;
    }
    case 78: {
      const z = y * 3.45 + 0.12 * sin(a + turn) - 0.6 * sin(turn);
      const trail = frac(cycle * 2 + floor(z + 0.5) * 0.34 - u);
      const ring = stripe(z, 0.187);
      k = cycle + 0.19 * floor(z + 0.5) + trail * 0.22;
      lum +=
        ring * (0.47 + 1.1 * (1 - trail) ** 4) +
        glow(trail, 0.16) * stripe(z, 0.39);
      white = glow(trail, 0.12) * stripe(z, 0.31) + 0.34 * stripe(z, 0.055);
      break;
    }
    case 79: {
      const px = x * (1 - 0.72 * y),
        py = (y - 0.42) * 1.9;
      const r = hypot(px, py),
        angle = Math.atan2(py, px);
      const bloom = 0.25 + 0.13 * sin(turn);
      const rim = r - bloom * (1 + 0.38 * cos(6 * angle - turn * 2));
      const ray = stripe((6 * angle) / TAU - cycle * 2, 0.13);
      k = r * 0.92 + cycle;
      lum +=
        1.24 * glow(rim, 0.114) +
        ray * sat(1 - r * 1.55) +
        0.45 * glow(rim - 0.14, 0.05);
      white = glow(r, 0.11) + glow(rim, 0.052) + glint * sat(2 * r - 0.4);
      break;
    }
    case 80: {
      const path = 2 * u + 2.1 * y + 0.35 * sin(y * TAU - turn) - t * 0.39;
      const band = stripe(path, 0.34);
      k = cycle + 0.5 * frac(path + 0.5) + 0.2 * y;
      lum +=
        0.28 * band + 0.84 * band ** 0.5 + 0.2 * stripe(path - 0.39, 0.052);
      white =
        0.84 * stripe(path + 0.22, 0.075) + 0.32 * stripe(path - 0.24, 0.067);
      break;
    }
    case 81: {
      const hem = 0.18 + 0.09 * cos(3 * a - turn * 2) + 0.055 * sin(turn);
      const pleats = stripe(9 * u - 2 * y - cycle * 2, 0.31);
      const sash = stripe(2 * u + 1.5 * y + cycle * 2, 0.095);
      k = 0.5 * y + cycle + 0.22 * pleats;
      lum +=
        sat((hem - y) * 20) * (0.34 + 0.7 * pleats) +
        0.97 * glow(y - hem, 0.054) +
        sash * sat((y - hem) * 14);
      white = glow(y - hem, 0.025) + 0.77 * glint * sat((y - 0.27) * 6);
      break;
    }
    case 82: {
      const l = 2 * u + 2 * y - cycle * 2,
        r = 2 * u - 2 * y + cycle * 2;
      const A = stripe(l, 0.136),
        B = stripe(r, 0.136);
      k = cycle + (A > B ? 0.04 : 0.5) + 0.11 * y;
      lum += max(A, B) + 0.18 * max(stripe(l, 0.31), stripe(r, 0.31));
      white = min(A, B) * 1.3 + 0.8 * glint * sat(0.5 - max(A, B));
      break;
    }
    case 83: {
      const z = y * 3 + 0.16 * cos(3 * a + turn) + 0.24 * sin(turn);
      const line = stripe(z, 0.13),
        bell = glow(frac(z) - 0.22, 0.25) * stripe(6 * u + cycle, 0.23);
      k = 0.24 * floor(z + 0.5) + cycle;
      lum += 0.89 * line + 0.96 * bell + 0.12 * glow(frac(z), 0.38);
      white = 0.9 * stripe(z, 0.046) + bell ** 2 + 0.5 * glint;
      break;
    }
  }
  return [k, lum, white];
}
export { megaNames, megaPattern };
