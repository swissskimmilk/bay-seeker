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

// Union of same-size circles, however many. Each circle keeps the arcs no other
// circle covers, and the arcs are joined end to end where circles cross.
export function circlesUnion(places, km) {
  const seen = new Set(), c = [];
  for (const at of places) {
    const p = toPlane(at), k = Math.round(p[0] * 1e3) + "," + Math.round(p[1] * 1e3);   // same spot to 1 m
    if (!seen.has(k)) { seen.add(k); c.push(p); }
  }
  const TAU = 2 * Math.PI, turn = t => ((t % TAU) + TAU) % TAU, cell = 2 * km, grid = new Map();
  const id = (x, y) => x * 100003 + y;
  c.forEach((p, i) => { const k = id(Math.floor(p[0] / cell), Math.floor(p[1] / cell)); grid.has(k) ? grid.get(k).push(i) : grid.set(k, [i]); });
  const arcs = [], startsAt = c.map(() => []);
  c.forEach((p, i) => {
    const cover = [], gx = Math.floor(p[0] / cell), gy = Math.floor(p[1] / cell);
    for (let x = gx - 1; x <= gx + 1; x++) for (let y = gy - 1; y <= gy + 1; y++) for (const j of grid.get(id(x, y)) || []) {
      const dx = c[j][0] - p[0], dy = c[j][1] - p[1], d = Math.hypot(dx, dy);
      if (j === i || d >= 2 * km) continue;
      const mid = Math.atan2(dy, dx), half = Math.acos(d / (2 * km)), from = turn(mid - half);
      cover.push([from, from + 2 * half, j]);
    }
    if (!cover.length) { arcs.push({ i, from: 0, to: TAU, whole: true }); return; }
    cover.sort((m, n) => m[0] - n[0]);
    // walk once round from the first covered stretch, noting the gaps
    let end = cover[0][1];
    for (const [from, to, j] of [...cover.slice(1), [cover[0][0] + TAU, 0, cover[0][2]]]) {
      if (from > end + 1e-12) { const arc = { i, from: end, to: from, next: j }; startsAt[i].push(arc); arcs.push(arc); }
      end = Math.max(end, to);
    }
    // stretches that wrap past the start hide the first gaps
    const wrap = Math.max(...cover.map(v => v[1])) - TAU;
    if (wrap > cover[0][0]) for (const arc of [...startsAt[i]]) if (arc.from < wrap - 1e-12) {
      if (arc.to <= wrap + 1e-12) { arc.dead = true; } else arc.from = wrap;
    }
    startsAt[i] = startsAt[i].filter(v => !v.dead);
  });
  const step = Math.min(Math.PI / 8, 2 * Math.acos(Math.max(0, 1 - .004 / km)));   // within 4 m of a true circle
  const trace = (arc, ring) => {
    const n = Math.max(1, Math.ceil((arc.to - arc.from) / step)), [x, y] = c[arc.i];
    for (let k = 0; k < n; k++) { const t = arc.from + (arc.to - arc.from) * k / n; ring.push(snap([x + km * Math.cos(t), y + km * Math.sin(t)])); }
  };
  const outer = [], holes = [];
  for (const first of arcs) {
    if (first.dead || first.used) continue;
    const ring = [];
    for (let arc = first; arc && !arc.used;) {
      arc.used = true; trace(arc, ring);
      if (arc.whole) break;
      const x = c[arc.i][0] + km * Math.cos(arc.to), y = c[arc.i][1] + km * Math.sin(arc.to), q = c[arc.next];
      const at = turn(Math.atan2(y - q[1], x - q[0]));
      let best = null, off = 1e-3;
      for (const v of startsAt[arc.next]) { const d = Math.abs(turn(v.from - at + Math.PI) - Math.PI); if (d < off) { off = d; best = v; } }
      arc = best;
    }
    if (ring.length < 3) continue;
    let area = 0; ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; area += p[0] * q[1] - q[0] * p[1]; });
    ring.push(ring[0]);
    (area > 0 ? outer : holes).push({ ring, area: Math.abs(area) });
  }
  outer.sort((m, n) => m.area - n.area);
  const polys = outer.map(o => [o.ring]);
  for (const o of holes) {
    const i = outer.findIndex(v => v.area > o.area && inRing(v.ring, o.ring[0]));
    if (i >= 0) polys[i].push(o.ring);
  }
  return polys;
}
function inRing(ring, p) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if (crosses(ring[i], ring[j], p)) inside = !inside;
  return inside;
}
const crosses = (a, b, p) => (a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0];

// Each area gets its edges sorted into 1 km strips and squares the first time it
// is asked about, so testing 18,000 stops stays quick for any shape.
const indexes = new WeakMap();
function indexOf(area) {
  let ix = indexes.get(area);
  if (ix) return ix;
  const strips = new Map(), squares = new Map(), put = (m, k, v) => { const l = m.get(k); l ? l.push(v) : m.set(k, [v]); };
  for (const poly of area) for (const ring of poly) for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1], b = ring[i], e = [a, b];
    for (let y = Math.floor(Math.min(a[1], b[1])); y <= Math.floor(Math.max(a[1], b[1])); y++) put(strips, y, e);
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
    for (let k = 0; k < n; k++) {
      const p = [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n], q = [a[0] + (b[0] - a[0]) * (k + 1) / n, a[1] + (b[1] - a[1]) * (k + 1) / n];
      for (let x = Math.floor(Math.min(p[0], q[0])); x <= Math.floor(Math.max(p[0], q[0])); x++)
        for (let y = Math.floor(Math.min(p[1], q[1])); y <= Math.floor(Math.max(p[1], q[1])); y++) put(squares, x * 100003 + y, [p, q]);
    }
  }
  indexes.set(area, ix = { strips, squares });
  return ix;
}

export function contains(area, p) {
  let inside = false;
  for (const [a, b] of indexOf(area).strips.get(Math.floor(p[1])) || []) if (crosses(a, b, p)) inside = !inside;
  return inside;
}

// Does a circle of `km` around plane point p touch the area?
export function touches(area, p, km) {
  if (contains(area, p)) return true;
  const { squares } = indexOf(area), k2 = km * km;
  for (let x = Math.floor(p[0] - km); x <= Math.floor(p[0] + km); x++) for (let y = Math.floor(p[1] - km); y <= Math.floor(p[1] + km); y++)
    for (const [a, b] of squares.get(x * 100003 + y) || []) {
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
