import { MILE, BOX, distance, toPlane, contains, touches, circle, forMap, both, merge, wholeArea, areaFromPoints, fromLonLatPolys } from "./geo.js";
import { art, TYPE_COLOR } from "./art.js";
import { CURSES, POWERUPS, BONUSES, forSize } from "./cards.js";
import { TYPES, SIZES, RADII, PLACE_KINDS, TENTACLE_KINDS, kindOf, effect, nearest, within, describe, answerText, milesText, borderAt } from "./questions.js";
import { search, mapsSearch, mapsPlace } from "./places.js";
import { createMap, boxBounds } from "./map.js";

const $ = s => document.querySelector(s);
const ADMIN = new URLSearchParams(location.search).has("admin");
const COLORS = ["#f2a900", "#1f6fe5", "#d1495b", "#2a9d6f", "#8a4fd3", "#e4722b", "#1797a6", "#b5478f", "#6f7d1c", "#5b6cc4"];
const OFF = ["school", "owl", "shuttle"], RAILISH = ["rail", "metro", "cable", "ferry"];
const PHOTOS = ["Any building visible from the station", "Widest street", "A tree", "Tallest structure in your sightline", "You (selfie)", "The sky",
  "Tallest building visible from the station", "Trace of the nearest street", "Two buildings", "Restaurant interior", "Park", "Grocery store aisle", "Place of worship", "Train platform"];

// ---------- small helpers
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith("on")) el[k] = v;
    else if (k === "style") el.style.cssText = v;
    else if (v !== false && v != null) el.setAttribute(k === "cls" ? "class" : k, v === true ? "" : v);
  }
  el.append(...kids.flat(9).filter(x => x != null && x !== false));
  return el;
}
const btn = (text, onclick, cls = "") => h("button", { cls: "btn " + cls, onclick }, text);
const chip = (text, on, onclick) => h("button", { cls: "chip", "aria-pressed": String(!!on), onclick }, text);
const toggle = (on, onclick, label) => h("button", { cls: "switch", role: "switch", "aria-checked": String(!!on), "aria-label": label, onclick });
const rgb = (hex, a = 255) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).concat(a);
const inkOn = hex => { const [r, g, b] = rgb(hex); return r * .299 + g * .587 + b * .114 > 150 ? "#1d2050" : "#fff"; };
let toastTimer;
function toast(text) { const t = $("#toast"); t.textContent = text; t.classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), 3500); }

// ---------- state
const blankGame = () => ({ name: "Bay Area", size: "medium", area: "counties", cities: [], counties: ["San Francisco", "San Mateo", "Marin", "Alameda", "Contra Costa"], polygon: [], lines: null });
const S = Object.assign({ qs: [], hidden: {}, show: null, key: "" }, JSON.parse(localStorage.seeker || "{}"));
if (!S.v && S.game?.area === "all") delete S.game;   // saved before the five-county default
S.v = 2;
S.game = { ...blankGame(), ...S.game };
const save = () => { try { localStorage.seeker = JSON.stringify(S); } catch { toast("This phone would not save the game"); } };
let map, me = null, tab = "ask", view = null, draft = null, picking = null, focus = null, tapped = null;
let glyphs = [];   // every character any label needs, so the font is prepared once
let lines = new Map(), stops = [], osm = {}, borders = {}, agencies = [];
let shown = { kind: null, text: "", list: [], source: "", capped: false };
let version = 0;   // goes up whenever what is left changes
let base = [], region = [], alive = new Set(), losses = new Map();

// ---------- data
async function loadData() {
  const get = f => fetch(f).then(r => { if (!r.ok) throw new Error(f); return r.json(); });
  const index = get("data/agencies.json").then(l => Promise.all(l.map(a => get(`data/${a.key}.json`).then(d => ({ ...d, region: a.region })))));
  const [pl, bo, ag] = await Promise.all([get("data/places.json").catch(() => ({})), get("data/borders.json"), index]);
  for (const k in pl) osm[k] = pl[k].map(([name, a, o, off]) => ({ id: `osm:${a},${o}`, name, at: [a, o], off: !!off }));
  borders = bo; agencies = ag;
  for (const a of ag) {
    const mine = a.stops.map(([name, la, lo]) => ({ name, at: [la, lo], ll: [lo, la], xy: toPlane([la, lo]), agency: a.key, lines: [] }));
    for (const r of a.routes) {
      r.agency = a.key; r.agencyName = a.name;
      r.dirs = r.dirs.map(d => ({ to: d.to, some: new Set(d.some), stops: d.stops.map(i => mine[i]) }));
      for (const d of r.dirs) for (const s of d.stops) if (!s.lines.includes(r.id)) s.lines.push(r.id);
      lines.set(r.id, r);
    }
    for (const s of mine) s.rail = s.lines.some(id => lines.get(id).kind === "rail");
    stops.push(...mine);
  }
  glyphs = [...new Set([...stops.map(s => s.name), ...Object.values(osm).flat().map(p => p.name)].join(""))];
  osm.bart = stops.filter(s => s.agency === "bart").map(s => ({ id: "bart:" + s.name, name: s.name, at: s.at }));
}
const lineName = id => { const l = lines.get(id); return l ? `${l.agencyName} ${l.short}` : id; };
const inPlay = () => new Set(S.game.lines || [...lines.values()].filter(l => !OFF.includes(l.kind)).map(l => l.id));
const showing = () => new Set(S.show || [...lines.values()].filter(l => RAILISH.includes(l.kind)).map(l => l.id));
const zoneKm = () => SIZES[S.game.size].zone * MILE;

// ---------- what is left
function gameArea() {
  const g = S.game;
  if (g.area === "cities" && g.cities.length) return both(wholeArea(), merge(borders.city.filter(c => g.cities.includes(c.name)).map(c => fromLonLatPolys(c.polys))));
  if (g.area === "counties" && g.counties.length) return both(wholeArea(), merge(borders.county.filter(c => g.counties.includes(c.name)).map(c => fromLonLatPolys(c.polys))));
  if (g.area === "draw" && g.polygon.length > 2) return both(wholeArea(), areaFromPoints(g.polygon));
  return wholeArea();
}
function apply(q, area, set) {
  const e = effect(q, borders);
  if (!e) return null;
  const next = e.area ? e.area(area) : area, km = zoneKm();
  return { area: next, set: new Set([...set].filter(s => (!e.stop || e.stop(s)) && (!e.area || touches(next, s.xy, km)))) };
}
let field = new Set();
function newGameArea() {
  base = gameArea();
  const play = inPlay();
  field = new Set(stops.filter(s => s.lines.some(l => play.has(l)) && contains(base, s.xy)));
}
const upToCache = new Map();
function upTo(skip = "") {
  if (upToCache.version !== version) { upToCache.clear(); upToCache.version = version; }
  if (!upToCache.has(skip)) upToCache.set(skip, workOut(skip));
  return upToCache.get(skip);
}
function workOut(skip) {
  let area = base, set = field;
  const lost = new Map();
  for (const q of S.qs) {
    if (q.id === skip) continue;
    try {
      const r = apply(q, area, set);
      if (r) { lost.set(q.id, set.size - r.set.size); ({ area, set } = r); }
    } catch (e) { console.error(e); toast(`Could not work out "${describe(q, lineName)}"`); }
  }
  return { area, set, lost };
}
function recompute() {
  version++;
  const r = upTo(); region = r.area; alive = r.set; losses = r.lost;
  save(); top(); draw();
}

// What each possible answer would leave.
function outcomes(q) {
  const { area, set } = upTo(q.id);
  const list = q.type === "tentacle"
    ? [...within(q.at, q.places, q.miles).map(p => [p.id, p.name]), ["none", "Not within reach"]]
    : TYPES[q.type].answers;
  const out = [];
  list.forEach(([id, label], i) => {
    const r = apply({ ...q, answer: id, off: false }, area, set);
    if (r) out.push({ id, label, color: id === "none" ? "#7d878e" : COLORS[i % COLORS.length], area: r.area, count: r.set.size, set: r.set });
  });
  return { out, total: set.size };
}

// ---------- map drawing
// deck.gl only re-uploads a layer when its data array is a new one, so arrays are
// kept until something they depend on changes. Rebuilding them on every pan is what
// makes phones run out of memory.
const kept = new Map();
function keep(name, deps, make) {
  const old = kept.get(name);
  if (old && old.deps.length === deps.length && old.deps.every((d, i) => d === deps[i])) return old.value;
  const value = make(); kept.set(name, { deps, value }); return value;
}
const drawn_ = new WeakMap(), drawable = area => { if (!drawn_.has(area)) drawn_.set(area, forMap(area)); return drawn_.get(area); };
// some lines are nearly black, which vanishes on the dark map
const onMap = (hex, dark) => { const c = rgb(hex), l = c[0] * .299 + c[1] * .587 + c[2] * .114, k = dark && l < 130 ? (130 - l) / (255 - l) : 0; return c.map((v, i) => i < 3 ? Math.round(v + (255 - v) * k) : v); };
const RAIL_ZOOM = 10.3, BUS_ZOOM = 13;
const FONT = { fontFamily: "Overpass, sans-serif", fontWeight: 600, outlineWidth: 4, outlineColor: [255, 255, 255, 255], fontSettings: { sdf: true }, getTextAnchor: "start" };

function draw() {
  if (!map) return;
  const L = [], zoom = map.zoom(), focusLine = focus && lines.get(focus), split = draft?.split?.out, q = draft?.q, picked = q?.answer;
  const showKey = S.show ? S.show.join() : "", dark = isDark(), ink = rgb(dark ? "#f1f2ff" : "#1d2050");
  const poly = (id, area, fill, line, w = 2) => new deck.PolygonLayer({ id, data: drawable(area), getPolygon: d => d, getFillColor: fill || [0, 0, 0, 0], getLineColor: line, lineWidthUnits: "pixels", getLineWidth: w, stroked: true, filled: !!fill, updateTriggers: { getFillColor: String(fill), getLineColor: String(line) } });

  const paths = keep("paths", [focus, showKey], () => { const on = showing(); return [...lines.values()].filter(l => focusLine ? l === focusLine : on.has(l.id)).flatMap(l => l.lines.map(p => ({ l, p }))); });
  const thick = l => (l.kind === "rail" ? 5 : l.kind === "bus" ? 2.2 : 3.2) + (focusLine ? 2 : 0);
  L.push(new deck.PathLayer({ id: "lines", data: paths, getPath: d => d.p, widthUnits: "pixels", jointRounded: true, capRounded: true, getColor: d => onMap(d.l.color, dark), getWidth: d => thick(d.l), updateTriggers: { getWidth: focus, getColor: dark } }));

  const open = split ? upTo(q.id).area : region;
  if (!focusLine) L.push(new deck.SolidPolygonLayer({ id: "ruled-out", getPolygon: d => d, getFillColor: dark ? [6, 7, 20, 135] : [32, 42, 52, 135], data: keep("mask", [open], () => {
    const world = [[-128, 32], [-116, 32], [-116, 43], [-128, 43], [-128, 32]], holes = drawable(open);
    return [[world, ...holes.map(p => p[0])], ...holes.flatMap(p => p.slice(1).map(r => [r]))];
  }) }));
  if (split) split.forEach((o, i) => { if (!picked || picked === o.id) L.push(poly("split" + i, o.area, rgb(o.color, 70), rgb(o.color), 2.5)); });
  else L.push(poly("left", region, null, ink));

  // stops: stations from a regional zoom, bus stops once streets are readable
  const now = split && picked ? split.find(o => o.id === picked)?.set || alive : alive;
  const stopLayer = (id, data, big, visible) => new deck.ScatterplotLayer({ id, data, visible, pickable: visible, getPosition: s => s.ll, radiusUnits: "pixels", getRadius: big ? 5 : 3.5, stroked: true, lineWidthUnits: "pixels", getLineWidth: big ? 2 : 1.3,
    getFillColor: s => now.has(s) ? [255, 255, 255] : [165, 172, 178, 170], getLineColor: s => now.has(s) ? rgb("#1d2050") : [120, 128, 134, 170], updateTriggers: { getFillColor: now, getLineColor: now } });
  let labels = [];
  if (focusLine) {
    const own = keep("own", [focus], () => [...new Set(focusLine.dirs.flatMap(d => d.stops))]);
    L.push(stopLayer("stops-line", own, true, true));
    if (zoom > 13.5) labels = own;
  } else {
    const all = keep("stops", [field, showKey], () => { const on = showing(), l = stops.filter(s => field.has(s) || s.lines.some(x => on.has(x))); return { rail: l.filter(s => s.rail), bus: l.filter(s => !s.rail) }; });
    L.push(stopLayer("stops-bus", all.bus, false, zoom >= BUS_ZOOM), stopLayer("stops-rail", all.rail, true, zoom >= RAIL_ZOOM));
    labels = zoom > 15.5 ? [...all.rail, ...all.bus] : zoom > 12 ? all.rail : [];
  }
  const [s0, w0, n0, e0] = map.bounds(), inView = at => at[0] > s0 && at[0] < n0 && at[1] > w0 && at[1] < e0;
  const nameLayer = (id, data, color) => new deck.TextLayer({ ...FONT, outlineColor: dark ? [23, 26, 56, 255] : FONT.outlineColor, id, data, characterSet: glyphs, getPosition: p => [p.at[1], p.at[0]], getText: p => p.name, getSize: 13, getColor: color, getPixelOffset: [10, 0] });
  labels = labels.filter(s => inView(s.at)).slice(0, 120);
  if (labels.length) L.push(nameLayer("names", labels, ink));

  const pins = q?.places && !["line", "city", "county"].includes(q.kind) ? q.places : tab === "places" ? keep("pins", [shown.list, base], countable) : [];
  if (pins.length) {
    const hiddenKey = JSON.stringify(S.hidden), size = pins.length > 400 && zoom < 12 ? 3 : 7;
    L.push(new deck.ScatterplotLayer({ id: "places", data: pins, pickable: true, getPosition: p => [p.at[1], p.at[0]], radiusUnits: "pixels", getRadius: size, stroked: size > 3, lineWidthUnits: "pixels", getLineWidth: 2,
      getFillColor: p => isHidden(p) ? [170, 176, 181] : rgb(dark ? "#ff5c9a" : "#c2185b"), getLineColor: [255, 255, 255], updateTriggers: { getFillColor: hiddenKey + dark, getRadius: size } }));
    const near = pins.filter(p => inView(p.at));
    if (near.length <= 14) L.push(nameLayer("place-names", near, rgb(dark ? "#ffb3d1" : "#8a0f3f")));
  }
  if (tapped?.ll && field.has(tapped)) L.push(poly("zone", keep("zone", [tapped, S.game.size], () => circle(tapped.at, zoneKm(), 90)), rgb("#1f6fe5", 40), rgb("#1f6fe5")));

  const marks = [], lonlat = d => d.map(p => [p[1], p[0]]), blue = rgb("#1f6fe5");
  if (q?.at) marks.push({ at: q.at, c: "#1d2050" });
  if (q?.to) marks.push({ at: q.to, c: "#d1495b" });
  if (q?.at && q.to) L.push(new deck.PathLayer({ id: "move", data: [[q.at, q.to]], getPath: lonlat, widthUnits: "pixels", getWidth: 3, getColor: ink }));
  if (q?.type === "thermo" && q.miles) L.push(poly("reach", keep("reach", [q.at[0], q.at[1], q.miles], () => circle(q.at, q.miles * MILE, 120)), null, [...ink.slice(0, 3), 110], 1.5));
  const corners = picking?.points || (q?.type === "area" ? q.points : null);
  if (corners?.length) {
    marks.push(...corners.map(at => ({ at, c: "#1f6fe5" })));
    if (corners.length > 1) L.push(new deck.PathLayer({ id: "sketch", data: [[...corners, corners[0]]], getPath: lonlat, widthUnits: "pixels", getWidth: 3, getColor: blue }));
  }
  if (me) marks.push({ at: me, c: "#1f6fe5", me: true });
  L.push(new deck.ScatterplotLayer({ id: "marks", data: marks, getPosition: m => [m.at[1], m.at[0]], radiusUnits: "pixels", getRadius: m => m.me ? 8 : 6, getFillColor: m => rgb(m.c), stroked: true, lineWidthUnits: "pixels", getLineWidth: 3, getLineColor: [255, 255, 255] }));
  map.draw(L);
}

const boxOf = pts => pts.length ? [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))] : boxBounds;
// Frame the stops, not the shape: county lines run far out to sea.
const frame = set => map.fit(boxOf([...set].map(s => s.at)), pad());
const pad = () => (innerWidth >= 800 ? 0 : $("#sheet").offsetHeight);
function visibleCenter() {   // the middle of the map that the panel does not cover
  const [lat, lon] = map.center(), y = Math.asinh(Math.tan(lat * Math.PI / 180)) + (pad() - 60) / 2 * 2 * Math.PI / (256 * 2 ** map.zoom());
  return [Math.atan(Math.sinh(y)) * 180 / Math.PI, lon];
}

// ---------- location and picking
function locate(then) {
  if (!navigator.geolocation) return toast("This browser has no location");
  navigator.geolocation.getCurrentPosition(p => { me = [p.coords.latitude, p.coords.longitude]; then?.(me); draw(); },
    e => toast(e.code === 1 ? "Location is blocked for this site. Allow it in your browser settings." : "Could not find your location"), { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 });
}
function pickPoint(title, from, onMove, onDone) { picking = { title, onMove, onDone }; if (from) map.go(from, Math.max(11, map.zoom()), 60); startPick(from); }
function drawShape(points, onDone) { picking = { title: "Draw the area", points: [...points], onDone }; startPick(); }
function startPick(from) { document.body.classList.add("picking"); $("#cross").hidden = false; $("#pick").hidden = false; picking.onMove?.(from || map.center()); pickBar(); draw(); }
function endPick(ok) {
  const p = picking; picking = null;
  document.body.classList.remove("picking"); $("#cross").hidden = true; $("#pick").hidden = true;
  if (ok) p.onDone(p.points || map.center()); else p.onCancel?.();
  render(); draw();
}
function pickBar() {
  const p = picking; if (!p) return;
  const split = draft?.split && !p.points;
  $("#pick").replaceChildren(...[h("h2", {}, p.title),
    p.points ? h("p", { cls: "soft" }, `${p.points.length} ${p.points.length === 1 ? "corner" : "corners"}, 3 or more needed`) : null,
    split && splitBar(draft.split),
    split && h("p", {}, draft.split.out.slice(0, 4).map(o => `${o.label}: ${o.count.toLocaleString()}`).join(" · ")),
    p.points && h("div", { cls: "pair" }, btn("Undo", () => { p.points.pop(); pickBar(); draw(); }), btn("Add corner", () => { p.points.push(map.center()); pickBar(); draw(); }, "sun")),
    h("div", { cls: "pair" }, btn("Cancel", () => endPick(false)), h("button", { cls: "btn main", disabled: p.points && p.points.length < 3, onclick: () => endPick(true) }, p.points ? "Use this area" : "Use this point"))].filter(Boolean));
}

// ---------- places
// S.hidden lists the places switched away from their default
const leftOut = (kind, p) => (S.hidden[kind] || []).includes(p.id) !== !!p.off, isHidden = p => leftOut(shown.kind, p);
const fits = p => contains(base, toPlane(p.at));
const countable = () => shown.list.filter(p => fits(p) && (shown.source !== "google" || p.reviews >= 5));
const googleOn = () => !!S.key && map?.kind === "google";
const listed = k => googleOn() || osm[k.id]?.length;   // kinds we can offer
async function loadPlaces(kind, text) {
  shown = { kind, text, list: [], source: "", capped: false, busy: true }; render();
  try { const r = await search(kind === "bart" ? "" : S.key && map.kind === "google" ? S.key : "", text, osm[kind]); shown = { kind, text, ...r }; }
  catch (e) { shown = { kind, text, list: [], source: "", error: e.message }; }
  render(); draw();
}
async function placesFor(kind) {   // the places that count for a question
  const r = await search(kind !== "bart" && S.key && map.kind === "google" ? S.key : "", kindOf(kind).search, osm[kind]);
  return r.list.filter(p => fits(p) && !leftOut(kind, p) && (r.source !== "google" || p.reviews >= 5)).map(({ id, name, at }) => ({ id, name, at }));
}

// ---------- questions
const tentacleReaches = () => SIZES[S.game.size].tentacles.filter(m => TENTACLE_KINDS[m].map(kindOf).some(listed));
const firstTentacle = m => TENTACLE_KINDS[m].find(k => listed(kindOf(k)));
// A thermometer starts with an End the set distance away, toward the middle of what is left, so the split shows
// before anyone travels. It counts as planned until the seekers put in where they really ended up.
function planEnd(q) {
  const mid = alive.size ? [0, 1].map(i => [...alive].reduce((a, s) => a + s.at[i], 0) / alive.size) : q.at, far = distance(q.at, mid) > .3;
  const v = far ? [mid[0] - q.at[0], mid[1] - q.at[1]] : [.01, 0], km = q.miles * MILE * 1.001; let k = 1;
  for (let i = 0; i < 4; i++) k *= km / distance(q.at, [q.at[0] + v[0] * k, q.at[1] + v[1] * k]);
  q.to = [q.at[0] + v[0] * k, q.at[1] + v[1] * k]; q.planned = true;
}
const showMove = q => map.fit([Math.min(q.at[0], q.to[0]), Math.min(q.at[1], q.to[1]), Math.max(q.at[0], q.to[0]), Math.max(q.at[1], q.to[1])], pad());
function newDraft(type) {
  let at = me || visibleCenter();
  if (!me && alive.size && !contains(base, toPlane(at))) {   // off the game map: start at the stop nearest the middle of what is left
    const m = [0, 1].map(i => [...alive].reduce((a, s) => a + s.at[i], 0) / alive.size);
    at = nearest(m, [...alive]).place.at;
  }
  const q = { id: Date.now().toString(36), type, at };
  if (type === "radar") q.miles = 1;
  if (type === "match" || type === "measure") q.kind = "aquarium";
  if (type === "thermo") { q.miles = SIZES[S.game.size].thermo[0]; planEnd(q); }
  if (type === "tentacle") { q.miles = tentacleReaches()[0]; q.kind = firstTentacle(q.miles); }
  if (type === "photo") { q.note = PHOTOS[0]; delete q.at; }
  if (type === "area") { delete q.at; q.points = []; q.note = ""; }
  openDraft(q, true);
}
async function openDraft(q, fresh) { draft = { q: { ...q }, fresh }; view = "draft"; tapped = null; focus = null; await refill(); if (!pad() || pad() < innerHeight * .35) snapTo(1); }
async function refill() {
  const d = draft, q = d.q, needs = ["match", "measure", "tentacle"].includes(q.type) && !["line", "city", "county"].includes(q.kind);
  if (needs) {
    d.busy = true; render();
    try { const places = await placesFor(q.kind); if (draft !== d) return; q.places = places; d.error = places.length ? "" : `No ${kindOf(q.kind).label.toLowerCase()} inside the game map. By the rules the answer is null: no effect.`; }
    catch (e) { d.error = e.message; q.places = []; }
    d.busy = false;
  } else delete q.places;
  resplit(); render();
}
function ready(q) {
  if (q.type === "thermo") return !!q.to;
  if (q.type === "area") return q.points.length > 2;
  if (q.kind === "line") return !!q.line;
  if (q.type === "photo") return false;
  if (q.kind === "city" || q.kind === "county") return !!borderAt(borders[q.kind], q.at);
  return !q.places || q.places.length > 0;
}
function resplit() {
  const d = draft; if (!d) return;
  try { d.split = ready(d.q) ? outcomes(d.q) : null; } catch (e) { console.error(e); d.split = null; toast("That shape could not be worked out"); }
  draw();
}
const change = (patch, places) => { Object.assign(draft.q, patch); places ? refill() : (resplit(), render()); };
function splitBar(split) {
  const sum = split.out.reduce((a, o) => a + o.count, 0) || 1;
  return h("div", { cls: "bar" }, split.out.map(o => h("div", { style: `width:${100 * o.count / sum}%;background:${o.color}` })));
}
function commit(answered) {
  const q = draft.q;
  if (!answered) delete q.answer;
  if (!q.askedAt) q.askedAt = Date.now();
  const i = S.qs.findIndex(x => x.id === q.id);
  i < 0 ? S.qs.push(q) : S.qs.splice(i, 1, q);
  draft = null; view = null; recompute(); render();
}
function remove(id) {
  const i = S.qs.findIndex(q => q.id === id), [q] = S.qs.splice(i, 1);
  draft = null; view = null; recompute(); render();
  toast("Removed: " + describe(q, lineName));
}
const minsFor = q => q.type === "photo" && S.game.size === "large" ? 20 : TYPES[q.type].mins;
const clock = q => { const s = Math.round((q.askedAt + minsFor(q) * 6e4 - Date.now()) / 1000), a = Math.abs(s); return (s < 0 ? "Over by " : "") + `${Math.floor(a / 60)}:${String(a % 60).padStart(2, "0")}`; };

const ICONS = {
  me: '<circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>', fit: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  pin: '<path d="M12 21s-7-6.4-7-11.5a7 7 0 0 1 14 0C19 14.6 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.3"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', back: '<path d="M15 5l-7 7 7 7"/>',
  ask: '<circle cx="12" cy="12" r="9"/><path d="M9.3 9.5a2.8 2.8 0 1 1 3.9 2.6c-.8.4-1.2.9-1.2 1.7M12 16.7v.1"/>', cards: '<rect x="4" y="6" width="10" height="14" rx="2"/><path d="M10 3.5l8.2 2a2 2 0 0 1 1.4 2.5l-2.6 10"/>',
  lines: '<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M8.5 14.2v.1M15.5 14.2v.1M8 17l-2 4M16 17l2 4"/>', game: '<path d="M6 21V4M6 5h12l-2.5 4L18 13H6"/>',
};
function icon(name) { const t = document.createElement("template"); t.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`; return t.content.firstChild; }
const iconBtn = (name, label, onclick, cls = "") => h("button", { cls: "ic " + cls, "aria-label": label, onclick }, icon(name));
const strip = (...kids) => h("div", { cls: "strip" }, kids);
const fold = (title, ...kids) => h("details", {}, h("summary", {}, title), kids);

function pointRow(label, field_) {
  const q = draft.q;
  const set = p => { q[field_] = p; if (q.planned) field_ === "to" ? q.planned = false : planEnd(q); resplit(); };
  const gone = field_ === "to" && q.to && distance(q.at, q.to) / MILE, short = gone && !q.planned && q.miles && gone < q.miles * .99;
  return h("div", { cls: "point" }, h("span", {}, h("b", {}, label + (field_ === "to" && q.planned ? " (planned)" : "")), h("small", { cls: short ? "bad" : "" }, gone ? `${gone.toFixed(1)} mi from start${short ? `, short of ${q.miles}` : ""}` : q[field_] ? near(q[field_]) : "Not set")),
    iconBtn("me", label + ": my location", () => locate(p => { set(p); render(); map.go(p, Math.max(12, map.zoom()), pad()); }), "fill"),
    iconBtn("pin", label + ": pick on map", () => { const old = q[field_], was = [q.to, q.planned]; pickPoint(label, old || q.at, p => { set(p); pickBar(); }, set); picking.onCancel = () => { q[field_] = old; [q.to, q.planned] = field_ === "to" ? [old, was[1]] : was; resplit(); }; }, "fill"));
}
function near(at) { let b, d = 1e9; for (const s of stops) { const k = distance(at, s.at); if (k < d) { d = k; b = s; } } return b ? `${(d / MILE).toFixed(1)} mi from ${b.name}` : ""; }

const shortMiles = m => m === .25 ? "¼" : m === .5 ? "½" : String(m);
function draftView() {
  const { q, split, busy, error } = draft, t = TYPES[q.type];
  const kinds = (q.type === "tentacle" ? TENTACLE_KINDS[q.miles].map(kindOf) : PLACE_KINDS).filter(listed);
  const saved = S.qs.some(x => x.id === q.id), n = q.at && q.places && nearest(q.at, q.places), b = (q.kind === "city" || q.kind === "county") && borderAt(borders[q.kind], q.at);
  const kindChip = (id, label) => chip(label, q.kind === id, () => change({ kind: id, answer: undefined }, true));
  return [
    h("div", { cls: "hero", style: tint(TYPE_COLOR[q.type]) }, iconBtn("back", "Back", () => { draft = null; view = null; render(); draw(); }), h("div", { cls: "grow" }, h("h2", {}, t.label), h("small", {}, t.cost)), art(q.type)),
    saved && btn("Remove question", () => remove(q.id), "bad wide"),
    q.type === "thermo" && h("div", { cls: "miles" }, SIZES[S.game.size].thermo.map(m => chip(shortMiles(m) + " mi", q.miles === m, () => { q.miles = m; if (q.planned || !q.to) { planEnd(q); showMove(q); } change({}); }))),
    q.type === "radar" && h("div", { cls: "miles" }, RADII.map(m => chip(shortMiles(m) + " mi", q.miles === m, () => change({ miles: m }))), chip(RADII.includes(q.miles) ? "Other" : q.miles + " mi", !RADII.includes(q.miles), () => { draft.custom = true; render(); })),
    q.type === "radar" && draft.custom && h("input", { type: "number", inputmode: "decimal", min: .1, step: .1, value: q.miles, "aria-label": "Miles", onchange: e => +e.target.value > 0 && change({ miles: +e.target.value }) }),
    q.type === "tentacle" && tentacleReaches().length > 1 && strip(tentacleReaches().map(m => chip(m + " mi", q.miles === m, () => change({ miles: m, kind: firstTentacle(m), answer: undefined }, true)))),
    ["match", "measure", "tentacle"].includes(q.type) && strip(
      q.type === "match" && [["line", "Transit line"], ["city", "City"], ["county", "County"]].map(([id, l]) => kindChip(id, l)),
      q.type === "measure" && kindChip("bart", "BART station"), kinds.map(k => kindChip(k.id, k.label))),
    q.kind === "line" && linePicker(),
    q.type === "photo" && h("div", { cls: "chips" }, PHOTOS.map(p => chip(p, q.note === p, () => change({ note: p })))),
    q.type === "area" && [h("input", { type: "text", placeholder: "Question", value: q.note, oninput: e => { q.note = e.target.value; } }), btn(q.points.length ? "Redraw area" : "Draw area", () => drawShape(q.points, p => change({ points: p })), "wide")],
    q.at && q.kind !== "line" && pointRow(q.type === "thermo" ? "Start" : "Seekers", "at"),
    q.type === "thermo" && pointRow("End", "to"),
    busy && h("p", { cls: "soft" }, "Loading…"), error && h("p", { cls: "bad" }, error),
    n && q.type !== "tentacle" && h("p", { cls: "soft" }, `Nearest: ${n.place.name}, ${(n.km / MILE).toFixed(1)} mi`),
    (q.kind === "city" || q.kind === "county") && h("p", { cls: "soft" }, b ? b.name : `Not in a ${q.kind}`),
    split && [splitBar(split), h("div", { cls: split.out.length === 2 ? "pair" : "" }, split.out.map(o => h("button", { cls: "outcome", "aria-pressed": String(q.answer === o.id), onclick: () => change({ answer: q.answer === o.id ? undefined : o.id }) },
      h("i", { style: "background:" + o.color }), h("span", {}, o.label), h("b", {}, o.count.toLocaleString(), h("small", {}, `${Math.round(100 * o.count / (split.total || 1))}%`)))))],
    h("div", { cls: "foot" }, q.type === "photo" ? h("div", { cls: "pair" }, btn("Waiting", () => commit(false)), btn("Got it", () => { q.answer = "done"; commit(true); }, "main"))
      : q.answer ? btn("Save answer", () => commit(true), "sun wide") : split && !saved && t.mins > 0 && btn("Ask, answer later", () => commit(false), "main wide")),
  ];
}
function linePicker() {
  const q = draft.q;
  return h("div", { cls: "chips" }, [...lines.values()].filter(l => inPlay().has(l.id)).map(l =>
    h("button", { cls: "badge", style: `background:${l.color};color:${inkOn(l.color)};${q.line === l.id ? "outline:3px solid var(--ink);outline-offset:2px" : ""};min-height:38px`, "aria-label": lineName(l.id), onclick: () => change({ line: l.id }) }, ["muni", "bart"].includes(l.agency) ? l.short : lineName(l.id))));
}

function askTab() {
  return [
    h("div", { cls: "types" }, Object.entries(TYPES).filter(([id]) => id !== "tentacle" || tentacleReaches().length).map(([id, t]) => h("button", { cls: "tile", style: tint(TYPE_COLOR[id]), onclick: () => newDraft(id) }, art(id), h("b", {}, id === "area" ? "Custom" : t.label), h("small", {}, t.cost || "Draw an area")))),
    S.qs.length > 0 && h("h3", {}, `Asked (${S.qs.length})`),
    S.qs.map(q => h("div", { cls: "row clue" + (q.off ? " off" : "") }, h("span", { cls: "thumb", style: tint(TYPE_COLOR[q.type]) }, art(q.type)),
      h("button", { cls: "grow", onclick: () => openDraft(q) }, h("b", {}, describe(q, lineName)),
        h("small", {}, q.answer ? answerText(q) + (losses.get(q.id) ? `, −${losses.get(q.id).toLocaleString()} stops` : "") : h("span", { "data-clock": q.id }, clock(q)))),
      q.answer && q.type !== "photo" && toggle(!q.off, () => { q.off = !q.off; recompute(); render(); }, "Apply this question"),
      iconBtn("close", "Remove question", () => remove(q.id)))),
  ];
}

// ---------- cards
const tint = color => `--c:${color};--on:${["#3d7dff", "#8a63f5"].includes(color) ? "#fff" : "#1d2050"}`;   // white only reads on the two dark ones
let deckPart = S.hand?.length ? "hand" : "all", cardFilter = "", undoHand = null;
// The hand is a list of picture names; time bonuses are "time0" to "time4", so they follow the game size. It never goes into a shared link.
S.hand ||= []; S.handMax ||= 6;
const bonus = id => BONUSES[id.slice(4)]?.[["small", "medium", "large"].indexOf(S.game.size)];
const cardOf = id => /^time\d$/.test(id) ? ["time", "#ff9f1c", `+${bonus(id)} minutes`, "Counts if it's still in your hand when you're found."] : [...CURSES, ...POWERUPS].find(c => c[0] === id);
function setHand(hand, max = S.handMax, said) { undoHand = [S.hand, S.handMax]; S.hand = hand; S.handMax = max; save(); render(); toast(said); }
function addCard(id) { setHand([...S.hand, id], S.handMax, `${cardOf(id)[2]} added, ${S.hand.length + 1} of ${S.handMax} in hand`); }
function dropCard(at, played) {
  const id = S.hand[at], rest = S.hand.filter((_, i) => i !== at), empties = played && ["move", "brain"].includes(id);   // both cost the whole hand
  setHand(empties ? [] : rest, S.handMax + (played && id === "expand" ? 1 : 0), `${cardOf(id)[2]} ${played ? "played" : "discarded"}${empties ? ", hand discarded" : ""}`);
}
function handView() {
  const n = S.hand.length, times = S.hand.filter(id => bonus(id)).map(bonus), sum = times.reduce((a, b) => a + b, 0), extra = Math.max(0, ...times) * S.hand.filter(id => id === "duplicate").length;
  return [
    h("div", { cls: "handbar" }, h("span", {}, h("b", {}, `${n} of ${S.handMax}`), h("small", {}, "cards")), h("span", {}, h("b", {}, `+${sum + extra} min`), h("small", {}, extra ? "with Duplicate" : "in time bonuses")),
      undoHand && btn("Undo", () => { [S.hand, S.handMax] = undoHand; undoHand = null; save(); render(); }, "small")),
    n > S.handMax && h("p", { cls: "bad" }, `Over the limit. Play or discard ${n - S.handMax}.`),
    n ? h("div", { cls: "deck" }, S.hand.map((id, i) => cardBox(cardOf(id), h("div", { cls: "pair" }, bonus(id) ? null : btn("Play", () => dropCard(i, true), "main"), btn("Discard", () => dropCard(i, false))))))
      : h("p", { cls: "soft" }, "Your hand is empty. Find the card you drew and tap Add."),
    n > 0 || S.handMax > 6 ? btn("New round, empty hand", () => setHand([], 6, "Hand emptied"), "bad wide") : null,
  ];
}
const cardBox = ([pic, color, name, text, cost], actions) => h("article", { style: tint(color) }, h("div", { cls: "face" }, h("b", {}, name), art(pic)),
  h("p", {}, forSize(text, S.game.size)), cost && h("p", { cls: "cost" }, h("b", {}, "Cost: "), forSize(cost, S.game.size)), h("div", { cls: "acts" }, actions));
function cardsTab() {
  const list = h("div", {});
  const groups = [["curse", "Curses", CURSES], ["power", "Powerups", POWERUPS], ["time", "Time bonuses", [["time", "#ff9f1c", "Time bonus", "Adds minutes to your hiding time, but only if it's still in your hand when you're found."]]]];
  const adder = id => id === "time" ? h("div", { cls: "five" }, BONUSES.map((_, i) => btn(`+${bonus("time" + i)}`, () => addCard("time" + i), "main")))
    : CURSES.some(c => c[0] === id) && S.hand.includes(id) ? h("button", { cls: "btn wide", disabled: "" }, "In your hand") : btn("Add to hand", () => addCard(id), "main wide");
  const fill = () => {
    const f = cardFilter.trim().toLowerCase();
    const found = groups.filter(([id]) => deckPart === "all" || deckPart === id).map(([, label, cards]) => [label, cards.filter(c => [label, ...c.slice(2)].join(" ").toLowerCase().includes(f))]).filter(g => g[1].length);
    list.replaceChildren(...found.flatMap(([label, cards]) => [h("h3", {}, label), h("div", { cls: "deck" }, cards.map(c => cardBox(c, adder(c[0]))))]),
      h("p", { cls: "soft" }, found.length ? "In our own words. If your printed card differs, follow the card." : "No cards match."));
  };
  const parts = strip([["hand", `My hand (${S.hand.length})`], ["all", "All"], ["curse", "Curses"], ["power", "Powerups"], ["time", "Time"]].map(([id, l]) => chip(l, deckPart === id, () => { deckPart = id; $("#body").scrollTop = 0; render(); })));
  if (deckPart === "hand") return [parts, handView()];
  fill();
  return [parts, h("input", { type: "search", placeholder: "Find a card", "aria-label": "Find a card", value: cardFilter, oninput: e => { cardFilter = e.target.value; fill(); } }), list];
}

// ---------- lines
const KIND_NAMES = { rail: "", metro: "light rail", cable: "cable cars", ferry: "ferries", bus: "buses", transbay: "transbay", owl: "all-night", school: "school trips", shuttle: "free shuttle" };
const groupLines = (a, k) => [...lines.values()].filter(l => l.agency === a && l.kind === k);
const badge = l => h("span", { cls: "badge" + (l.agency === "bart" ? " dot" : ""), style: `background:${l.color};color:${inkOn(l.color)}` }, l.agency === "bart" ? l.short[0] : l.short);
let filter = "";
const openRegions = new Set();
function lineGroups(set, put) {
  return [...new Set(agencies.map(a => a.region))].map(region => {
    const box = fold(region, agencies.filter(a => a.region === region).map(a => [...new Set(a.routes.map(l => l.kind))].map(k => {
      const ls = groupLines(a.key, k), n = ls.filter(l => set.has(l.id)).length, label = `${a.name} ${k === "shuttle" ? "" : KIND_NAMES[k]}`.trim();
      return h("div", { cls: "row" }, h("div", { cls: "grow" }, label, h("small", {}, `${n} of ${ls.length}`)),
        toggle(n === ls.length, () => { ls.forEach(l => n === ls.length ? set.delete(l.id) : set.add(l.id)); put([...set]); }, label));
    })));
    box.open = openRegions.has(region);
    box.ontoggle = () => box.open ? openRegions.add(region) : openRegions.delete(region);
    return box;
  });
}
function linesTab() {
  if (view === "line") return lineView();
  if (view === "stop") return stopView();
  const set = showing(), put = v => { S.show = v; save(); render(); draw(); };
  const list = h("div", {});
  const fill = () => {
    const f = filter.trim().toLowerCase();
    if (!f) return list.replaceChildren(...lineGroups(set, put));
    list.replaceChildren(...[...lines.values()].filter(l => l.short.toLowerCase().startsWith(f) || l.name.toLowerCase().includes(f) || l.agencyName.toLowerCase().includes(f)).slice(0, 40).map(l => h("div", { cls: "row" },
      h("button", { cls: "grow", style: "display:flex;gap:11px;align-items:center", onclick: () => openLine(l.id) }, badge(l), h("span", {}, l.name, h("small", {}, l.agencyName))),
      toggle(set.has(l.id), () => { set.has(l.id) ? set.delete(l.id) : set.add(l.id); put([...set]); }, "Show " + lineName(l.id)))));
  };
  fill();
  return [h("input", { type: "search", placeholder: "Find a line or agency", "aria-label": "Find a line or agency", value: filter, oninput: e => { filter = e.target.value; fill(); } }), list];
}
function openLine(id) { focus = id; dir = 0; view = "line"; tab = "lines"; tapped = null; render(); draw(); const p = lines.get(id).lines.flat(); if (p.length) map.fit([Math.min(...p.map(x => x[1])), Math.min(...p.map(x => x[0])), Math.max(...p.map(x => x[1])), Math.max(...p.map(x => x[0]))], pad()); }
const backTo = () => iconBtn("back", "Back", () => { view = null; focus = null; tapped = null; render(); draw(); });
let dir = 0;
function lineView() {
  const l = lines.get(focus), d = l.dirs[dir] || l.dirs[0];
  return [h("div", { cls: "head" }, backTo(), badge(l), h("h2", {}, l.name)),
    l.dirs.length > 1 && h("div", { cls: "chips" }, l.dirs.map((x, i) => chip(x.to, x === d, () => { dir = i; render(); }))),
    d.some.size > 0 && h("p", { cls: "soft" }, "* some trips only"),
    h("ul", { cls: "stops", style: "--line:" + l.color }, d.stops.map((s, i) => h("li", {}, h("button", { cls: field.has(s) && !alive.has(s) ? "gone" : "", onclick: () => openStop(s, true) }, s.name + (d.some.has(i) ? " *" : "")))))];
}
function openStop(s, go) { tapped = s; view = "stop"; tab = "lines"; render(); draw(); if (go) map.go(s.at, 15.5, pad()); }
function stopView() {
  const s = tapped;
  return [h("div", { cls: "head" }, iconBtn("back", "Back", () => { view = focus ? "line" : null; tapped = null; render(); draw(); }), h("h2", {}, s.name)),
    h("p", {}, !field.has(s) ? "Not in this game" : alive.has(s) ? "Still possible" : "Ruled out"),
    s.lines.map(id => { const l = lines.get(id); return h("button", { cls: "row", onclick: () => openLine(id) }, badge(l), h("span", { cls: "grow" }, l.name, h("small", {}, l.agencyName))); })];
}

// ---------- places tab
let placeFilter = "";
function placesTab() {
  const list = countable().sort((a, b) => isHidden(a) - isHidden(b) || a.name.localeCompare(b.name)), google = googleOn(), rows = h("div", {});
  const go = e => { e.preventDefault(); const t = e.target.elements.q.value.trim(); if (t) loadPlaces(PLACE_KINDS.find(k => k.search === t.toLowerCase())?.id || t.toLowerCase(), t); };
  const fill = () => {
    const f = placeFilter.toLowerCase(), hits = list.filter(p => p.name.toLowerCase().includes(f));
    rows.replaceChildren(...hits.slice(0, 50).map(p => h("div", { cls: "row" + (isHidden(p) ? " off" : "") },
      h("button", { cls: "grow", onclick: () => map.go(p.at, 14, pad()) }, p.name, p.reviews != null && h("small", {}, [p.type, `${p.rating ?? "–"} stars`, `${p.reviews.toLocaleString()} reviews`].filter(Boolean).join(", "))),
      h("a", { href: mapsPlace(p), target: "_blank", rel: "noopener", cls: "link" }, "Google"),
      toggle(!isHidden(p), () => { const v = S.hidden[shown.kind] ||= []; const i = v.indexOf(p.id); i < 0 ? v.push(p.id) : v.splice(i, 1); save(); render(); draw(); }, "Count " + p.name))),
      hits.length > 50 ? h("p", { cls: "soft" }, `${(hits.length - 50).toLocaleString()} more`) : "");
  };
  fill();
  return [
    google && h("form", { onsubmit: go }, h("input", { name: "q", type: "search", placeholder: "Search Google Maps", value: shown.text })),
    strip(PLACE_KINDS.filter(listed).map(k => chip(k.label, shown.kind === k.id, () => { placeFilter = ""; loadPlaces(k.id, k.search); }))),
    shown.busy && h("p", { cls: "soft" }, "Loading…"), shown.error && h("p", { cls: "bad" }, shown.error),
    shown.kind && !shown.busy && !shown.error && [
      h("div", { cls: "head" }, h("h2", {}, `${list.filter(p => !isHidden(p)).length.toLocaleString()} in play`), h("a", { cls: "link", target: "_blank", rel: "noopener", href: mapsSearch(shown.text, visibleCenter(), map.zoom()) }, "Compare on Google")),
      list.length > 12 && h("input", { type: "search", placeholder: "Filter", "aria-label": "Filter places", value: placeFilter, oninput: e => { placeFilter = e.target.value; fill(); } }), rows],
  ];
}

// ---------- game tab, admin, sharing
const old = a => /^\d{8}$/.test(a.through) && a.through < new Date().toISOString().slice(0, 10).replace(/-/g, "");
const MUNI_NOTICE = "Muni data: Reproduced with permission granted by the City and County of San Francisco. The information has been provided by means of a nonexclusive, limited, and revocable license granted by the City and County of San Francisco. The City and County of San Francisco does not guarantee the accuracy, adequacy, completeness or usefulness of any information. The City and County of San Francisco provides this information \"as is,\" without warranty of any kind, express or implied, including but not limited to warranties of merchantability or fitness for a particular purpose, and assumes no responsibility for anyone's use of the information.";
const BAY = ["Alameda", "Contra Costa", "Marin", "Napa", "San Francisco", "San Mateo", "Santa Clara", "Solano", "Sonoma"];
const areaText = g => g.area === "cities" ? (g.cities.length ? g.cities.join(", ") : "No cities chosen yet") : g.area === "counties" ? (g.counties.length ? g.counties.map(c => c + " County").join(", ") : "No counties chosen yet") : g.area === "draw" ? "A drawn area" : "The whole Bay Area";
const setGame = patch => { Object.assign(S.game, patch); newGameArea(); recompute(); render(); };
let cityFilter = "";
function gameTab() {
  const g = S.game, s = SIZES[g.size];
  return [
    ADMIN ? adminView(g) : [h("h2", {}, g.name), h("p", { cls: "soft" }, `${areaText(g)}. ${s.label}, ${milesText(s.zone)} zones.`)],
    h("div", { cls: ADMIN ? "pair" : "" }, ADMIN && btn("Copy invite link", () => share(true), "sun"), btn("Share game", () => share(false), "main" + (ADMIN ? "" : " wide"))),
    S.qs.length > 0 && btn("Clear all questions", () => { const n = S.qs.length; S.qs = []; recompute(); render(); toast(`Cleared ${n} questions`); }, "bad wide"),
    h("h3", {}, "Colors"), h("div", { cls: "chips" }, [["", "Match phone"], ["light", "Light"], ["dark", "Dark"]].map(([id, l]) => chip(l, (S.theme || "") === id, () => { S.theme = id; save(); setTheme(); render(); }))),
    fold("Google key (optional)", S.key && h("p", { cls: googleOn() ? "soft" : "bad" }, googleOn() ? "Google Maps is on." : "Google refused this key."),
      h("input", { type: "password", autocomplete: "off", placeholder: "Paste your key", value: S.key, "aria-label": "Google Maps key", onchange: e => { S.key = e.target.value.trim(); S.badKey = null; save(); location.reload(); } }),
      h("p", { cls: "soft" }, "Stays on this phone.")),
    fold("Data and credits",
      agencies.some(old) && h("p", { cls: "bad" }, "Out of date: " + agencies.filter(old).map(a => a.name).join(", ")),
      h("p", { cls: "soft" }, "Transit: each agency's published schedule. " + agencies.filter(a => a.through === "state").map(a => a.name).join(", ") + ": Caltrans (CC BY). Places © OpenStreetMap contributors. Borders: US Census Bureau. A fan project, not affiliated with Jet Lag: The Game or any agency."),
      h("p", { cls: "soft" }, MUNI_NOTICE)),
  ];
}
function adminView(g) {
  const play = inPlay(), cities = h("div", { cls: "chips" });
  const fill = () => cities.replaceChildren(...borders.city.map(c => c.name).sort().filter(n => g.cities.includes(n) || n.toLowerCase().includes(cityFilter.toLowerCase()))
    .map(n => chip(n, g.cities.includes(n), () => { setGame({ cities: g.cities.includes(n) ? g.cities.filter(x => x !== n) : [...g.cities, n] }); if (S.game.cities.length) frame(field); })));
  fill();
  return [
    h("input", { type: "text", value: g.name, "aria-label": "Game name", onchange: e => setGame({ name: e.target.value || "Bay Area" }) }),
    h("h3", {}, "Map"),
    strip([["counties", "Counties"], ["cities", "Cities"], ["draw", "Draw it"], ["all", "Everywhere"]].map(([id, l]) => chip(l, g.area === id, () => setGame({ area: id })))),
    g.area === "counties" && h("div", { cls: "chips" }, BAY.map(n => chip(n, g.counties.includes(n), () => {
      setGame({ counties: g.counties.includes(n) ? g.counties.filter(x => x !== n) : [...g.counties, n] }); if (S.game.counties.length) frame(field); }))),
    g.area === "cities" && [h("input", { type: "search", placeholder: "Find a city", value: cityFilter, oninput: e => { cityFilter = e.target.value; fill(); } }), cities],
    g.area === "draw" && btn(g.polygon.length ? "Edit area" : "Draw area", () => drawShape(g.polygon, p => { setGame({ polygon: p }); frame(field); }), "wide"),
    h("h3", {}, "Size"), h("div", { cls: "chips" }, Object.entries(SIZES).map(([id, s]) => chip(s.label, g.size === id, () => setGame({ size: id })))),
    h("h3", {}, "Lines in play"), lineGroups(play, v => setGame({ lines: v })),
  ];
}
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
async function encode(o) { const b = await pipe(new TextEncoder().encode(JSON.stringify(o)), new CompressionStream("deflate-raw")); let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
async function decode(s) { const b = Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0)); return JSON.parse(new TextDecoder().decode(await pipe(b, new DecompressionStream("deflate-raw")))); }
async function share(invite) {
  // only the places near the edges matter, but sending them all keeps both phones identical
  const url = location.origin + location.pathname + "#g=" + await encode({ game: S.game, hidden: S.hidden, qs: invite ? [] : S.qs });
  try { if (navigator.share && matchMedia("(pointer:coarse)").matches) await navigator.share({ title: S.game.name, url }); else { await navigator.clipboard.writeText(url); toast("Link copied"); } }
  catch (e) { if (e.name !== "AbortError") toast("Could not copy the link"); }
}
async function openLink() {
  const m = location.hash.match(/^#g=(.+)/); if (!m) return;
  history.replaceState(null, "", location.pathname + location.search);
  try {
    const g = await decode(m[1]);
    if (S.qs.length && !g.qs.length && S.game.name === g.game.name) g.qs = S.qs;   // reopening an invite mid-game keeps the questions
    Object.assign(S, { game: { ...blankGame(), ...g.game }, hidden: g.hidden || {}, qs: g.qs || [] }); save();
  } catch { toast("That game link is damaged"); }
}

// ---------- shell
function top() {
  $("#top").replaceChildren(h("b", {}, alive.size.toLocaleString()), h("span", {}, `of ${field.size.toLocaleString()} stops left`), h("span", { cls: "right" }, ADMIN ? "Admin" : S.game.name));
}
const TABS = [["ask", "Ask", askTab], ["cards", "Cards", cardsTab], ["lines", "Lines", linesTab], ["places", "Places", placesTab], ["game", "Game", gameTab]];
let last = "";
function render() {
  $("#tabs").replaceChildren(...TABS.map(([id, label]) => h("button", { "aria-current": String(tab === id), onclick: () => { tab = id; view = null; draft = null; focus = null; tapped = null; if (pad() < 100 && innerWidth < 800) snapTo(1); render(); draw(); } }, icon(id === "places" ? "pin" : id), h("span", {}, label))));
  document.body.style.cssText = draft ? tint(TYPE_COLOR[draft.q.type]) : "";
  const body = $("#body"), at = [tab, view, focus, draft?.q.id].join(), keep = at === last ? body.scrollTop : 0; last = at;
  body.replaceChildren(...[view === "draft" ? draftView() : TABS.find(t => t[0] === tab)[2]()].flat(9).filter(x => x != null && x !== false && x !== 0 && x !== ""));
  body.scrollTop = keep;
  body.querySelectorAll(".strip").forEach(el => { const on = el.querySelector("[aria-pressed=true]"); if (on) el.scrollLeft = on.offsetLeft - el.clientWidth / 2 + on.offsetWidth / 2; });
}
const SNAPS = [28, .53, .86];
let snap = 1;
function snapTo(i) { snap = i; document.documentElement.style.setProperty("--sheet", i ? Math.round(SNAPS[i] * innerHeight) + "px" : SNAPS[0] + "px"); }
function grabbing() {
  const g = $("#grab"), sheet = $("#sheet"), body = $("#body"); let y0, h0, moved, lastY, lastT, speed;
  const begin = y => { y0 = lastY = y; h0 = sheet.offsetHeight; moved = false; speed = 0; lastT = performance.now(); sheet.classList.add("drag"); };
  const move = y => {
    const now = performance.now(); if (Math.abs(y - y0) > 5) moved = true;
    if (now > lastT) speed = .6 * (y - lastY) / (now - lastT) + .4 * speed;
    lastY = y; lastT = now;
    document.documentElement.style.setProperty("--sheet", Math.max(28, Math.min(innerHeight * .9, h0 + y0 - y)) + "px");
  };
  const end = () => {
    if (y0 == null) return; y0 = null; sheet.classList.remove("drag");
    if (!moved) return snapTo(h0 < 100 ? 1 : 0);
    const px = SNAPS.map((s, i) => i ? s * innerHeight : s), now = sheet.offsetHeight, flick = performance.now() - lastT < 80 && Math.abs(speed) > .5;
    const next = flick ? (speed > 0 ? px.findLastIndex(p => p < now) : px.findIndex(p => p > now)) : -1;
    snapTo(next >= 0 ? next : px.map((p, i) => [Math.abs(p - now), i]).sort((a, b) => a[0] - b[0])[0][1]);
  };
  g.onpointerdown = e => { begin(e.clientY); g.setPointerCapture(e.pointerId); };
  g.onpointermove = e => { if (y0 != null) move(e.clientY); };
  g.onpointerup = g.onpointercancel = end;

  // The panel's contents pull it too: down when they are already at the top, up when there is nothing to scroll.
  let from = null, pulling = false;
  body.addEventListener("touchstart", e => { from = e.touches.length === 1 && innerWidth < 800 && !e.target.closest("input") ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
  body.addEventListener("touchmove", e => {
    if (!from) return;
    const { clientX: x, clientY: y } = e.touches[0], dx = x - from[0], dy = y - from[1];
    if (!pulling) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 4) return;
      const still = body.scrollHeight <= body.clientHeight + 1;
      if (!e.cancelable || Math.abs(dx) > Math.abs(dy) || !(dy > 0 ? body.scrollTop <= 0 : still)) { from = null; return; }   // an ordinary scroll
      pulling = true; begin(y);
    }
    e.preventDefault(); move(y);
  }, { passive: false });
  const release = () => { from = null; if (pulling) { pulling = false; moved = true; end(); } };
  body.addEventListener("touchend", release); body.addEventListener("touchcancel", release);
}
function onTap(at, hit) {
  if (picking) return;
  const o = hit?.object, id = hit?.layer?.id;
  if (id?.startsWith("stops") && view !== "draft") return openStop(o);
  if (id === "places") return toast(o.name);
}
function gpuLost() {   // phones drop the graphics context when memory is short or the app is in the background
  if (Date.now() - (sessionStorage.gpuLost || 0) < 20000) return toast("The map stopped. Reload to restart it.");
  sessionStorage.gpuLost = Date.now();
  const again = () => { if (!document.hidden) location.reload(); };
  document.hidden ? addEventListener("visibilitychange", again, { once: true }) : setTimeout(again, 300);
}

function setTheme() {
  const now = isDark();
  if (document.documentElement.classList.toggle("dark", now) === wasDark) return;
  wasDark = now; map?.theme(); draw();
}
let wasDark = isDark();
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", setTheme);

async function start() {
  snapTo(1); grabbing(); addEventListener("resize", () => { if (!document.activeElement?.matches("input")) snapTo(snap); }); performance.mark("start");
  $("#body").append(h("h2", {}, "Loading the map…"));
  try { await Promise.all([loadData(), openLink()]); } catch (e) { console.error(e); $("#body").replaceChildren(h("h2", {}, "The map data did not load"), h("p", {}, "Check your connection, then reload.")); return; }
  performance.measure("data", "start");
  newGameArea();
  if (ADMIN) tab = "game";
  addEventListener("google-key-refused", () => {   // go back to the open map rather than leave a dead one
    S.badKey = S.key; save(); location.reload();
  });
  map = await createMap($("#map"), S.key === S.badKey ? "" : S.key, { tap: onTap, error: toast, lost: gpuLost, move: () => { if (picking?.onMove) picking.onMove(map.center()); draw(); } });
  $("#fabs").replaceChildren(
    h("button", { "aria-label": "Show what is left", onclick: () => frame(alive) }, icon("fit")),
    h("button", { "aria-label": "My location", onclick: () => locate(p => map.go(p, 14, pad())) }, icon("me")));
  recompute(); render(); performance.measure("ready", "start");
  if (S.game.area !== "all") frame(field); else map.go([37.79, -122.33], 11, pad());
  setInterval(() => document.querySelectorAll("[data-clock]").forEach(el => { const q = S.qs.find(x => x.id === el.dataset.clock); if (q) el.textContent = clock(q); }), 1000);
  addEventListener("hashchange", async () => { await openLink(); newGameArea(); recompute(); render(); });
  if ("serviceWorker" in navigator && location.hostname !== "localhost") navigator.serviceWorker.register("sw.js");
}
start();
