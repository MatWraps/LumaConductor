// Parameters use actual units. A curve is a sorted list of [relative time, value] pairs.
export const spatialNames = [
  "Echo front",
  "Radar fan",
  "Arc lightning",
  "Event horizon",
  "Prism tunnel",
  "Wrap wave",
  "Fireline",
  "Prop relay",
];
const clamp = (x) => Math.max(0, Math.min(1, x)),
  fract = (x) => x - Math.floor(x),
  tau = 2 * Math.PI;
const hash = (x) => fract(Math.sin(x * 127.1) * 43758.54);
const width = ["Width", 0.04, 0.5, 0.01, 0.27],
  origin = [
    ["Origin X", 0, 1, 0.01, 0.5],
    ["Origin Y", 0, 1, 0.01, 0.5],
  ];
export function fields(id) {
  let rows =
    {
      0: [
        ["Ribbon count", 1, 10, 0.1, 2.15],
        ["Width", 0.03, 0.5, 0.01, 0.42],
        ["Twist", -2, 2, 0.05, 0.25],
      ],
      2: [...origin, width],
      7: [
        ["Arms", 1, 16, 1, 4],
        ["Thickness", 0.03, 0.5, 0.01, 0.39],
        ["Curl", -5, 5, 0.1, 1.4],
      ],
      9: [
        ["Density", 0.2, 4, 0.1, 1],
        ["Wind", -2, 2, 0.05, 0],
        ["Flake size", 0.01, 0.3, 0.01, 0.09],
      ],
      10: [
        ...origin,
        ["Radius", 0.1, 2, 0.05, 1.15],
        ["Decay", 0, 4, 0.1, 0],
        ["Particles", 5, 150, 1, 45],
      ],
      16: [
        ["Wraps", 0.2, 8, 0.1, 1.9],
        ["Spacing", 0.03, 0.5, 0.01, 0.23],
      ],
      17: [
        ["Wraps", 0.2, 9, 0.1, 2.6],
        ["Strands", 1, 10, 1, 3],
      ],
      91: [["Trail", 0.1, 5, 0.1, 1.5]],
    }[id] ||
    (id >= 84
      ? [...origin, width]
      : id >= 50 && id <= 57
        ? [
            ["Angle", -180, 180, 1, 0],
            ["Width", 0.03, 0.7, 0.01, 0.167],
            ["Softness", 0.2, 4, 0.1, 1],
            ["Travel", 0.2, 3, 0.01, 1.34],
          ]
        : id >= 58 && id <= 65
          ? [
              ["Low bin", 0, 15, 1, 0],
              ["High bin", 0, 15, 1, 15],
              ["Sensitivity", 0.1, 4, 0.1, 1],
              ["Hold", 0, 12, 1, 0],
            ]
          : []);
  return [
    ...rows,
    ["Light level", 0, 2, 0.01, 1],
    ["Color offset", 0, 4, 0.05, 0],
  ];
}
export function validateParams(o) {
  if (o == null) return;
  if (
    typeof o !== "object" ||
    Array.isArray(o) ||
    Object.keys(o).length > 12 ||
    Object.values(o).some(
      (a) =>
        !Array.isArray(a) ||
        !a.length ||
        a.length > 101 ||
        a.some(
          (v, i) =>
            !Array.isArray(v) ||
            v.length !== 2 ||
            !v.every(Number.isFinite) ||
            v[0] < 0 ||
            v[0] > 1 ||
            Math.abs(v[1]) > 360 ||
            (i && v[0] <= a[i - 1][0]),
        ),
    )
  )
    throw Error("Invalid effect keyframes.");
}
export function value(points, t, fallback) {
  if (!points?.length) return fallback;
  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i];
    if (t <= x) {
      if (!i) return y;
      const [a, b] = points[i - 1];
      return b + ((y - b) * (t - a)) / (x - a);
    }
  }
  return points.at(-1)[1];
}
export function parameters(scene, frame) {
  if (!scene.params) return {};
  const t = clamp(
      (frame - scene.start) / Math.max(1, scene.end - scene.start - 1),
    ),
    res = {};
  for (const [k, min, max, step, def] of fields(scene.effect)) {
    const v = Math.max(min, Math.min(max, value(scene.params[k], t, def)));
    res[k] = step === 1 ? Math.round(v) : v;
  }
  return res;
}
export function spatial(id, x, y, t, p, seed, rank, total) {
  const X = x - (p["Origin X"] ?? 0.5),
    Y = y - (p["Origin Y"] ?? 0.5),
    r = Math.hypot(X, Y),
    a = Math.atan2(Y, X) / tau,
    w = p.Width ?? 0.27;
  const glow = (z, b = w) => clamp(1 - Math.abs(z) / b),
    band = (z, b) => glow(fract(z + 0.5) - 0.5, b);
  let k = 0,
    l = 0,
    h = 0;
  if ([86, 89, 90].includes(id)) {
    x = X + 0.5;
    y = Y + 0.5;
  }
  switch (id) {
    case 84: {
      let d = r * 1.2 - fract(t / 3);
      l = glow(d, w * 0.46) + 0.5 * glow(d + 0.17, w * 0.28);
      k = r - t * 0.1;
      h = glow(d, 0.023);
      break;
    }
    case 85: {
      let q = fract(t * 0.23 - a);
      l = clamp(1 - q / w) ** 2 + 0.22 * band(7 * r - t * 0.4, 0.07);
      k = a + t * 0.04;
      h = glow(q, 0.018);
      break;
    }
    case 86: {
      let tick = Math.floor(t * 3),
        q =
          y -
          0.5 -
          0.28 * Math.sin(10 * x + tick) -
          0.24 * (hash(Math.floor(x * 44) + tick * 44) - 0.5);
      l =
        glow(q, w) * (0.4 + hash(tick)) +
        0.6 * glow(q + 0.16 * Math.sin(x * 21), 0.04);
      h = glow(q, 0.045);
      k = x + tick * 0.17;
      break;
    }
    case 87: {
      let q = 3 * a - 1.4 * Math.log(0.02 + r) - t * 0.45;
      k = q * 0.2;
      l = band(q, w) * clamp((r - 0.06) * 9);
      h = glow(r - 0.11, 0.03);
      break;
    }
    case 88: {
      let q = -Math.log(0.015 + r) * 3 + t * 0.68;
      k = q * 0.25 + a;
      l = band(q, w) + 0.5 * band(a * 12, 0.06);
      h = band(q, 0.05) * band(a * 6, 0.2);
      break;
    }
    case 89: {
      let q = 2 * x + 0.6 * Math.sin(6 * y + t) - t * 0.4;
      k = q * 0.4;
      l = band(q, w) + 0.45 * band(q + 0.35, w);
      h = band(q, 0.04);
      break;
    }
    case 90: {
      let f =
        1 -
        y +
        0.16 * Math.sin(21 * x + t * 2) +
        0.13 * Math.cos(41 * x - t * 3) +
        0.1 * seed;
      k = f * 0.35;
      l = clamp((f - 0.22) / w);
      h = glow(f - 0.87, 0.16) * 0.5 + seed ** 18 * fract(t + seed);
      break;
    }
    case 91: {
      let d = fract((t - rank) / total) * total;
      l = glow(d, p.Trail ?? 1.5);
      h = glow(d, 0.18);
      k = rank * 0.26 + y * 0.16;
      break;
    }
  }
  return [k, l + 0.025, h];
}
