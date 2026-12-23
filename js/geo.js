// Geometry for eliminations. Everything is worked out on a flat plane in km
// (azimuthal equidistant, centred on the bay), where distances across the
// play area are right to about 0.01%.
const R = 6371.0088, LAT0 = 37.7, LON0 = -122.15, D = Math.PI / 180;
export const BOX = { s: 36.95, w: -123.1, n: 38.6, e: -121.5 };  // keep in step with tools/build_places.py
export const MILE = 1.609344;

export function toPlane([lat, lon]) {
  const a = lat * D, b = LAT0 * D, dl = (lon - LON0) * D;
  const cosc = Math.sin(b) * Math.sin(a) + Math.cos(b) * Math.cos(a) * Math.cos(dl);
  const c = Math.acos(Math.min(1, cosc)), k = c < 1e-9 ? 1 : c / Math.sin(c);
  return [R * k * Math.cos(a) * Math.sin(dl),
          R * k * (Math.cos(b) * Math.sin(a) - Math.sin(b) * Math.cos(a) * Math.cos(dl))];
}

export function toLonLat([x, y]) {
  const p = Math.hypot(x, y), c = p / R, b = LAT0 * D;
  if (p < 1e-9) return [LON0, LAT0];
  const lat = Math.asin(Math.cos(c) * Math.sin(b) + y * Math.sin(c) * Math.cos(b) / p);
  const lon = Math.atan2(x * Math.sin(c), p * Math.cos(b) * Math.cos(c) - y * Math.sin(b) * Math.sin(c));
  return [LON0 + lon / D, lat / D];
}

export function distance(p, q) {   // km, on the sphere
  const a = p[0] * D, b = q[0] * D;
  const h = Math.sin((b - a) / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin((q[1] - p[1]) * D / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const pc = () => globalThis.polygonClipping;
const snap = p => [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6];

function ringFromLatLon(points) {
  const r = points.map(p => snap(toPlane(p)));
  r.push(r[0]);
  return r;
}

export function wholeArea() {
  const pts = [], N = 40;
  const side = (a, b) => { for (let i = 0; i < N; i++) pts.push([a[0] + (b[0] - a[0]) * i / N, a[1] + (b[1] - a[1]) * i / N]); };
  const { s, w, n, e } = BOX;
  side([s, w], [s, e]); side([s, e], [n, e]); side([n, e], [n, w]); side([n, w], [s, w]);
  return [[ringFromLatLon(pts)]];
}

export function circle(at, km, steps = 180) {
  const [x, y] = toPlane(at), ring = [];
  for (let i = 0; i < steps; i++) {
    const t = 2 * Math.PI * i / steps;
    ring.push(snap([x + km * Math.cos(t), y + km * Math.sin(t)]));
  }
  ring.push(ring[0]);
  return [[ring]];
}

export const areaFromPoints = points => [[ringFromLatLon(points)]];

// Census rings are [lon, lat]
export const fromLonLatPolys = polys =>
  polys.map(poly => poly.map(ring => ring.map(([lo, la]) => snap(toPlane([la, lo])))));

// Everywhere nearer to `mine` than to any of `others`.
export function nearestCell(mine, others) {
  const a = toPlane(mine), far = 400;
  let ring = [[-far, -far], [far, -far], [far, far], [-far, far]];
  for (const o of others) {
    const b = toPlane(o), nx = b[0] - a[0], ny = b[1] - a[1];
    if (Math.hypot(nx, ny) < 1e-6) continue;
    const c = (b[0] ** 2 + b[1] ** 2 - a[0] ** 2 - a[1] ** 2) / 2;
    const side = p => p[0] * nx + p[1] * ny - c, next = [];
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length], sp = side(p), sq = side(q);
      if (sp <= 0) next.push(p);
      if ((sp < 0 && sq > 0) || (sp > 0 && sq < 0)) {
        const t = sp / (sp - sq);
        next.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
    });
    ring = next;
  }
  ring = ring.map(snap);
  return [[[...ring, ring[0]]]];
}

export const both = (a, b) => (a.length && b.length ? pc().intersection(a, b) : []);
export const minus = (a, b) => (a.length && b.length ? pc().difference(a, b) : a);
export const merge = shapes => (shapes.length ? pc().union(shapes[0], ...shapes.slice(1)) : []);

export function contains(area, p) {
  let inside = false;
  for (const poly of area) for (const ring of poly)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
  return inside;
}

// Does a circle of `km` around plane point p touch the area?
export function touches(area, p, km) {
  if (contains(area, p)) return true;
  const k2 = km * km;
  for (const poly of area) for (const ring of poly)
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i];
      if (Math.min(a[0], b[0]) - km > p[0] || Math.max(a[0], b[0]) + km < p[0] ||
          Math.min(a[1], b[1]) - km > p[1] || Math.max(a[1], b[1]) + km < p[1]) continue;
      const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
      if ((p[0] - a[0] - t * dx) ** 2 + (p[1] - a[1] - t * dy) ** 2 <= k2) return true;
    }
  return false;
}

// Plane area -> [lon, lat] polygons for drawing, long edges subdivided.
export const forMap = area => area.map(poly => poly.map(ring => {
  const out = [];
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1], b = ring[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4));
    for (let k = 0; k < n; k++) out.push(toLonLat([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]));
  }
  out.push(out[0]);
  return out;
}));
