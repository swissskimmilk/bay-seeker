import { MILE, BOX, distance, toPlane, contains, touches, circle, forMap, both, merge, wholeArea, areaFromPoints, fromLonLatPolys } from "./geo.js";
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
const inkOn = hex => { const [r, g, b] = rgb(hex); return r * .299 + g * .587 + b * .114 > 150 ? "#14171a" : "#fff"; };
let toastTimer;
function toast(text) { const t = $("#toast"); t.textContent = text; t.classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), 3500); }

// ---------- state
const blankGame = () => ({ name: "Bay Area", size: "medium", area: "all", cities: [], counties: [], polygon: [], lines: null });
const S = Object.assign({ qs: [], hidden: {}, show: null, key: "" }, JSON.parse(localStorage.seeker || "{}"));
S.game = { ...blankGame(), ...S.game };
const save = () => { try { localStorage.seeker = JSON.stringify(S); } catch { toast("This phone would not save the game"); } };
let map, me = null, tab = "ask", view = null, draft = null, picking = null, focus = null, tapped = null;
let lines = new Map(), stops = [], osm = {}, borders = {}, agencies = [];
let shown = { kind: null, text: "", list: [], source: "", capped: false };
let base = [], region = [], alive = new Set(), losses = new Map();

// ---------- data
async function loadData() {
  const get = f => fetch(f).then(r => { if (!r.ok) throw new Error(f); return r.json(); });
  const index = get("data/agencies.json").then(l => Promise.all(l.map(a => get(`data/${a.key}.json`).then(d => ({ ...d, region: a.region })))));
  const [pl, bo, ag] = await Promise.all([get("data/places.json").catch(() => ({})), get("data/borders.json"), index]);
  for (const k in pl) osm[k] = pl[k].map(([name, a, o]) => ({ id: `osm:${a},${o}`, name, at: [a, o] }));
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
function upTo(skip) {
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
function draw() {
  if (!map) return;
  const L = [], show = showing(), focusLine = focus && lines.get(focus);
  const poly = (id, area, fill, line, w = 2) => new deck.PolygonLayer({ id, data: forMap(area), getPolygon: d => d, getFillColor: fill, getLineColor: line || [0, 0, 0, 0], lineWidthUnits: "pixels", getLineWidth: w, stroked: !!line, filled: !!fill, updateTriggers: { getFillColor: String(fill), getLineColor: String(line) } });
  const split = draft?.split?.out;
  const world = [[-128, 32], [-116, 32], [-116, 43], [-128, 43], [-128, 32]];
  const holes = forMap(split ? upTo(draft.q.id).area : region);
  const paths = [...lines.values()].filter(l => focusLine ? l === focusLine : show.has(l.id)).flatMap(l => l.lines.map(p => ({ l, p })));
  const thick = l => (l.kind === "rail" ? 5 : ["metro", "cable", "ferry"].includes(l.kind) ? 3.5 : 2.2) + (focusLine ? 2 : 0);
  const pathProps = { data: paths, getPath: d => d.p, widthUnits: "pixels", jointRounded: true, capRounded: true, updateTriggers: { getWidth: focus } };
  L.push(new deck.PathLayer({ ...pathProps, id: "casing", getColor: [255, 255, 255, 220], getWidth: d => thick(d.l) + 2 }));
  L.push(new deck.PathLayer({ ...pathProps, id: "lines", getColor: d => rgb(d.l.color), getWidth: d => thick(d.l) }));

  if (!focusLine) L.push(new deck.SolidPolygonLayer({ id: "ruled-out", data: [[world, ...holes.map(p => p[0])], ...holes.flatMap(p => p.slice(1).map(r => [r]))], getPolygon: d => d, getFillColor: [32, 42, 52, 135] }));
  if (split) split.forEach((o, i) => { if (!draft.q.answer || draft.q.answer === o.id) L.push(poly("split" + i, o.area, rgb(o.color, 70), rgb(o.color), 2.5)); });
  else L.push(poly("left", region, null, rgb("#14171a"), 2));

  const only = focusLine && new Set(focusLine.dirs.flatMap(d => d.stops));
  const dots = stops.filter(s => only ? only.has(s) : field.has(s) || s.lines.some(l => show.has(l)));
  const big = s => s.rail || !!only, close = map.zoom() > 13.2;
  const possible = s => split && draft.q.answer ? split.find(o => o.id === draft.q.answer)?.set.has(s) : alive.has(s);
  L.push(new deck.ScatterplotLayer({ id: "stops", data: dots, pickable: true, getPosition: s => s.ll, radiusUnits: "meters", getRadius: s => big(s) ? 60 : 16,
    radiusMinPixels: 1.1, radiusMaxPixels: 9, stroked: true, lineWidthUnits: "pixels", getLineWidth: s => big(s) ? 2 : close ? 1.2 : 0,
    getFillColor: s => !possible(s) ? [150, 158, 165, 120] : big(s) || close ? [255, 255, 255] : [40, 60, 84, 170], getLineColor: s => possible(s) ? (big(s) || close ? rgb("#14171a") : [0, 0, 0, 0]) : [110, 118, 125, 120],
    updateTriggers: { getFillColor: [close, alive, draft?.split, draft?.q.answer], getLineColor: [close, alive, draft?.split, draft?.q.answer], getLineWidth: [close, focus], getRadius: focus } }));
  if (map.zoom() > 14.2 || only || map.zoom() > 11.5)
    L.push(new deck.TextLayer({ id: "names", data: dots.filter(s => map.zoom() > 15.3 || s.rail || (only && map.zoom() > 13.5)), getPosition: s => s.ll, getText: s => s.name, getSize: s => s.rail ? 14 : 12,
      fontFamily: "Overpass, sans-serif", fontWeight: 600, characterSet: "auto", getColor: rgb("#14171a"), outlineWidth: 4, outlineColor: [255, 255, 255, 255], fontSettings: { sdf: true }, getTextAnchor: "start", getPixelOffset: [9, 0] }));

  const pins = draft?.q.places && !["line", "city", "county"].includes(draft.q.kind) ? draft.q.places : tab === "places" ? countable() : [];
  L.push(new deck.ScatterplotLayer({ id: "places", data: pins, pickable: true, getPosition: p => [p.at[1], p.at[0]], radiusUnits: "pixels", getRadius: 7, stroked: true, lineWidthUnits: "pixels", getLineWidth: 2,
    getFillColor: p => isHidden(p) ? [170, 176, 181] : rgb("#c2185b"), getLineColor: [255, 255, 255], updateTriggers: { getFillColor: JSON.stringify(S.hidden) } }));
  if (pins.length && (pins.length < 12 || map.zoom() > (pins.length < 80 ? 11.8 : 13.5)))
    L.push(new deck.TextLayer({ id: "place-names", data: pins, getPosition: p => [p.at[1], p.at[0]], getText: p => p.name, getSize: 12, fontFamily: "Overpass, sans-serif", fontWeight: 600, characterSet: "auto", getColor: rgb("#8a0f3f"), outlineWidth: 4, outlineColor: [255, 255, 255, 255], fontSettings: { sdf: true }, getTextAnchor: "start", getPixelOffset: [11, 0] }));

  if (tapped?.ll && field.has(tapped)) L.push(poly("zone", circle(tapped.at, zoneKm(), 90), rgb("#1f6fe5", 40), rgb("#1f6fe5"), 2));
  const marks = [];
  const q = draft?.q;
  if (q?.at) marks.push({ at: q.at, c: "#14171a" }); if (q?.to) marks.push({ at: q.to, c: "#d1495b" });
  if (q?.at && q.to) L.push(new deck.PathLayer({ id: "move", data: [[q.at, q.to]], getPath: d => d.map(p => [p[1], p[0]]), widthUnits: "pixels", getWidth: 3, getColor: rgb("#14171a") }));
  const drawn = picking?.points || (q?.type === "area" ? q.points : null);
  if (drawn?.length) {
    marks.push(...drawn.map(at => ({ at, c: "#1f6fe5" })));
    if (drawn.length > 1) L.push(new deck.PathLayer({ id: "sketch", data: [[...drawn, drawn[0]]], getPath: d => d.map(p => [p[1], p[0]]), widthUnits: "pixels", getWidth: 3, getColor: rgb("#1f6fe5") }));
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
    p.points ? h("p", { cls: "soft" }, p.points.length < 3 ? "Move the map and add a corner under the circle. Three or more corners make an area." : `${p.points.length} corners`) : h("p", { cls: "soft" }, "Move the map under the circle."),
    split && splitBar(draft.split),
    split && h("p", {}, draft.split.out.slice(0, 4).map(o => `${o.label}: ${o.count.toLocaleString()}`).join(" · ")),
    p.points && h("div", { cls: "pair" }, btn("Undo corner", () => { p.points.pop(); pickBar(); draw(); }), btn("Add corner", () => { p.points.push(map.center()); pickBar(); draw(); }, "sun")),
    h("div", { cls: "pair" }, btn("Cancel", () => endPick(false)), h("button", { cls: "btn main", disabled: p.points && p.points.length < 3, onclick: () => endPick(true) }, p.points ? "Use this area" : "Use this point"))].filter(Boolean));
}

// ---------- places
const isHidden = p => (S.hidden[shown.kind] || []).includes(p.id);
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
  const gone = new Set(S.hidden[kind] || []);
  return r.list.filter(p => fits(p) && !gone.has(p.id) && (r.source !== "google" || p.reviews >= 5)).map(({ id, name, at }) => ({ id, name, at }));
}

// ---------- questions
const tentacleReaches = () => SIZES[S.game.size].tentacles.filter(m => TENTACLE_KINDS[m].map(kindOf).some(listed));
const firstTentacle = m => TENTACLE_KINDS[m].find(k => listed(kindOf(k)));
function newDraft(type) {
  let at = me || visibleCenter();
  if (!me && alive.size && !contains(base, toPlane(at))) {   // off the game map: start at the stop nearest the middle of what is left
    const m = [0, 1].map(i => [...alive].reduce((a, s) => a + s.at[i], 0) / alive.size);
    at = nearest(m, [...alive]).place.at;
  }
  const q = { id: Date.now().toString(36), type, at };
  if (type === "radar") q.miles = 1;
  if (type === "match" || type === "measure") q.kind = "aquarium";
  if (type === "thermo") q.to = null;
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

function pointRow(label, field_) {
  const q = draft.q;
  const set = p => { q[field_] = p; resplit(); };
  return h("div", { cls: "point" }, h("span", {}, label, q[field_] && h("small", { cls: "soft", style: "display:block" }, near(q[field_]))),
    btn("My location", () => locate(p => { set(p); render(); map.go(p, Math.max(12, map.zoom()), pad()); })),
    btn("Pick", () => { const old = q[field_]; pickPoint(label, old || q.at, p => { set(p); pickBar(); }, set); picking.onCancel = () => set(old); }));
}
function near(at) { let b, d = 1e9; for (const s of stops) { const k = distance(at, s.at); if (k < d) { d = k; b = s; } } return b ? `${(d / MILE).toFixed(1)} mi from ${b.name}` : ""; }

function draftView() {
  const { q, split, busy, error } = draft, t = TYPES[q.type];
  const kinds = (q.type === "tentacle" ? TENTACLE_KINDS[q.miles].map(kindOf) : PLACE_KINDS).filter(listed);
  const saved = S.qs.some(x => x.id === q.id);
  const n = q.at && q.places && nearest(q.at, q.places);
  return [
    h("div", { cls: "head" }, h("button", { cls: "back", "aria-label": "Back", onclick: () => { draft = null; view = null; render(); draw(); } }, "‹"), h("h2", {}, t.label), h("span", { cls: "soft" }, t.cost)),
    h("p", { cls: "soft" }, t.ask),
    split && [splitBar(split), h("div", { cls: split.out.length === 2 ? "pair" : "" }, split.out.map(o => h("button", { cls: "outcome", "aria-pressed": String(q.answer === o.id), onclick: () => change({ answer: q.answer === o.id ? undefined : o.id }) },
      h("i", { style: "background:" + o.color }), h("span", {}, o.label), h("b", {}, o.count.toLocaleString(), h("small", {}, `${Math.round(100 * o.count / (split.total || 1))}%`))))),
      h("p", { cls: "soft" }, "Stops left under each answer. Tap one to see it alone. A stop on the edge can count in both.")],
    q.type === "radar" && h("div", { cls: "chips" }, RADII.map(m => chip(milesText(m), q.miles === m, () => change({ miles: m }))),
      chip(RADII.includes(q.miles) ? "Choose" : milesText(q.miles), !RADII.includes(q.miles), () => { draft.custom = true; render(); })),
    q.type === "radar" && draft.custom && h("input", { type: "number", min: .1, step: .1, value: q.miles, "aria-label": "Miles", onchange: e => +e.target.value > 0 && change({ miles: +e.target.value }) }),
    q.type === "tentacle" && tentacleReaches().length > 1 && h("div", { cls: "chips" }, tentacleReaches().map(m => chip(milesText(m) + " reach", q.miles === m, () => change({ miles: m, kind: firstTentacle(m), answer: undefined }, true)))),
    (q.type === "match" || q.type === "measure" || q.type === "tentacle") && h("div", { cls: "chips" },
      q.type === "match" && [["line", "Transit line"], ["city", "City"], ["county", "County"]].map(([id, l]) => chip(l, q.kind === id, () => change({ kind: id, answer: undefined }, true))),
      q.type === "measure" && chip("BART station", q.kind === "bart", () => change({ kind: "bart", answer: undefined }, true)),
      kinds.map(k => chip(k.label, q.kind === k.id, () => change({ kind: k.id, answer: undefined }, true)))),
    q.kind === "line" && linePicker(),
    q.type === "photo" && h("div", { cls: "chips" }, PHOTOS.map(p => chip(p, q.note === p, () => change({ note: p })))),
    q.type === "area" && [h("input", { type: "text", placeholder: "What was the question?", value: q.note, oninput: e => { q.note = e.target.value; } }),
      btn(q.points.length ? "Redraw the area" : "Draw the area", () => drawShape(q.points, p => change({ points: p })), "wide")],
    q.at && q.kind !== "line" && pointRow(q.type === "thermo" ? "Start" : "Seekers at", "at"),
    q.type === "thermo" && pointRow("End", "to"),
    busy && h("p", {}, "Loading places…"), error && h("p", { cls: "bad" }, error),
    n && q.type !== "tentacle" && h("p", {}, `Your nearest: ${n.place.name}, ${(n.km / MILE).toFixed(1)} mi`),
    (q.kind === "city" || q.kind === "county") && h("p", {}, borderAt(borders[q.kind], q.at) ? `You are in ${borderAt(borders[q.kind], q.at).name}` : `That point is not in a ${q.kind}.`),
    q.type === "photo" ? h("div", { cls: "pair" }, btn("Waiting for it", () => commit(false)), btn("Got the photo", () => { q.answer = "done"; commit(true); }, "main"))
      : (split || q.answer) && (q.answer ? btn(`Save answer: ${answerText(q)}`, () => commit(true), "sun wide") : !saved && t.mins && btn("Ask it, answer later", () => commit(false), "main wide")),
    saved && btn("Remove question", () => remove(q.id), "bad wide"),
  ];
}
function linePicker() {
  const q = draft.q;
  return h("div", { cls: "chips" }, [...lines.values()].filter(l => inPlay().has(l.id)).map(l =>
    h("button", { cls: "badge", style: `background:${l.color};color:${inkOn(l.color)};${q.line === l.id ? "outline:3px solid var(--ink);outline-offset:2px" : ""};min-height:38px`, "aria-label": lineName(l.id), onclick: () => change({ line: l.id }) }, ["muni", "bart"].includes(l.agency) ? l.short : lineName(l.id))));
}

function askTab() {
  return [
    h("h2", {}, "Try a question"), h("p", { cls: "soft" }, "See how it would split the map. Nothing is recorded until you ask it."),
    h("div", { cls: "types" }, Object.entries(TYPES).filter(([id]) => id !== "tentacle" || tentacleReaches().length).map(([id, t]) => h("button", { onclick: () => newDraft(id) }, h("b", {}, t.label), h("small", {}, t.cost || "Anything else")))),
    h("h3", {}, S.qs.length ? `Asked (${S.qs.length})` : "Asked"),
    !S.qs.length && h("p", { cls: "soft" }, "Questions you ask will be listed here."),
    S.qs.map(q => h("div", { cls: "row" + (q.off ? " off" : "") },
      h("button", { cls: "grow", onclick: () => openDraft(q) }, h("b", {}, describe(q, lineName)),
        h("small", {}, q.answer ? answerText(q) + (losses.get(q.id) ? `, ruled out ${losses.get(q.id).toLocaleString()} stops` : "") : h("span", { "data-clock": q.id }, clock(q)))),
      q.answer && q.type !== "photo" && toggle(!q.off, () => { q.off = !q.off; recompute(); render(); }, "Apply this question"),
      h("button", { cls: "back", style: "margin:0", "aria-label": "Remove question", onclick: () => remove(q.id) }, "×"))),
  ];
}

// ---------- lines
const KIND_NAMES = { rail: "", metro: "light rail", cable: "cable cars", ferry: "ferries", bus: "buses", transbay: "transbay", owl: "all-night", school: "school trips", shuttle: "free shuttle" };
const groupLines = (a, k) => [...lines.values()].filter(l => l.agency === a && l.kind === k);
const badge = l => h("span", { cls: "badge" + (l.agency === "bart" ? " dot" : ""), style: `background:${l.color};color:${inkOn(l.color)}` }, l.agency === "bart" ? l.short[0] : l.short);
let filter = "";
function lineGroups(set, put) {
  return [...new Set(agencies.map(a => a.region))].map(region => [h("h3", {}, region), agencies.filter(a => a.region === region).map(a =>
    [...new Set(a.routes.map(l => l.kind))].map(k => {
      const ls = groupLines(a.key, k), n = ls.filter(l => set.has(l.id)).length, label = `${a.name} ${k === "shuttle" ? "" : KIND_NAMES[k]}`.trim();
      return h("div", { cls: "row" }, h("div", { cls: "grow" }, h("b", {}, label), h("small", {}, `${n} of ${ls.length} lines` + (k === "shuttle" ? ", free shuttle" : ""))),
        toggle(n === ls.length, () => { ls.forEach(l => n === ls.length ? set.delete(l.id) : set.add(l.id)); put([...set]); }, label));
    }))]);
}
function linesTab() {
  if (view === "line") return lineView();
  if (view === "stop") return stopView();
  const set = showing(), put = v => { S.show = v; save(); render(); draw(); };
  const list = h("div", {});
  const fill = () => {
    const f = filter.trim().toLowerCase();
    list.replaceChildren(...[...lines.values()].filter(l => !f || l.short.toLowerCase().startsWith(f) || l.name.toLowerCase().includes(f)).map(l => h("div", { cls: "row" },
      h("button", { cls: "grow", style: "display:flex;gap:11px;align-items:center", onclick: () => openLine(l.id) }, badge(l), h("span", {}, l.name, h("small", {}, l.agencyName))),
      toggle(set.has(l.id), () => { set.has(l.id) ? set.delete(l.id) : set.add(l.id); put([...set]); }, "Show " + lineName(l.id)))));
  };
  fill();
  return [h("h2", {}, "Lines on the map"), lineGroups(set, put), h("h3", {}, "All lines"),
    h("input", { type: "search", placeholder: "Line number or name", value: filter, oninput: e => { filter = e.target.value; fill(); } }), list];
}
function openLine(id) { focus = id; dir = 0; view = "line"; tab = "lines"; tapped = null; render(); draw(); const p = lines.get(id).lines.flat(); if (p.length) map.fit([Math.min(...p.map(x => x[1])), Math.min(...p.map(x => x[0])), Math.max(...p.map(x => x[1])), Math.max(...p.map(x => x[0]))], pad()); }
const backTo = () => h("button", { cls: "back", "aria-label": "Back", onclick: () => { view = null; focus = null; tapped = null; render(); draw(); } }, "‹");
let dir = 0;
function lineView() {
  const l = lines.get(focus), d = l.dirs[dir] || l.dirs[0];
  return [h("div", { cls: "head" }, backTo(), badge(l), h("h2", {}, l.name)),
    l.dirs.length > 1 && h("div", { cls: "chips" }, l.dirs.map((x, i) => chip("To " + x.to, x === d, () => { dir = i; render(); }))),
    h("p", { cls: "soft" }, `${d.stops.length} stops. Crossed out means ruled out.${d.some.size ? " * is served by some trips only." : ""}`),
    h("ul", { cls: "stops", style: "--line:" + l.color }, d.stops.map((s, i) => h("li", {}, h("button", { cls: field.has(s) && !alive.has(s) ? "gone" : "", onclick: () => openStop(s, true) }, s.name + (d.some.has(i) ? " *" : "")))))];
}
function openStop(s, go) { tapped = s; view = "stop"; tab = "lines"; render(); draw(); if (go) map.go(s.at, 15.5, pad()); }
function stopView() {
  const s = tapped;
  return [h("div", { cls: "head" }, h("button", { cls: "back", "aria-label": "Back", onclick: () => { view = focus ? "line" : null; tapped = null; render(); draw(); } }, "‹"), h("h2", {}, s.name)),
    h("p", {}, !field.has(s) ? "Not a hiding stop in this game." : alive.has(s) ? `Still possible. The ring is its ${milesText(SIZES[S.game.size].zone)} hiding zone.` : "Ruled out."),
    h("h3", {}, "Lines here"), s.lines.map(id => { const l = lines.get(id); return h("button", { cls: "row", onclick: () => openLine(id) }, badge(l), h("span", { cls: "grow" }, l.name, h("small", {}, l.agencyName))); })];
}

// ---------- places tab
function placesTab() {
  const list = countable().sort((a, b) => a.name.localeCompare(b.name)), at = map ? map.center() : [37.8, -122.3];
  const go = e => { e.preventDefault(); const t = e.target.elements.q.value.trim(); if (t) loadPlaces(PLACE_KINDS.find(k => k.search === t.toLowerCase())?.id || t.toLowerCase(), t); };
  const google = googleOn(), missing = PLACE_KINDS.filter(k => !listed(k)).map(k => k.label.toLowerCase());
  return [h("h2", {}, "Places"),
    google && h("form", { onsubmit: go }, h("input", { name: "q", type: "search", placeholder: "Search Google Maps", value: shown.text })),
    h("div", { cls: "chips" }, PLACE_KINDS.filter(listed).map(k => chip(k.label, shown.kind === k.id, () => loadPlaces(k.id, k.search)))),
    !google && h("p", { cls: "soft" }, "From OpenStreetMap, so check against Google Maps before you play and switch off anything that should not count."),
    missing.length > 0 && h("p", { cls: "soft" }, `No list yet for: ${missing.join(", ")}.`),
    shown.busy && h("p", {}, "Searching…"), shown.error && h("p", { cls: "bad" }, shown.error),
    shown.kind && !shown.busy && !shown.error && [
      h("p", {}, `${list.length} in the game map` + (shown.source === "google" ? " with 5 or more reviews" : "") + (shown.capped ? ". There are more than Google will list, so some are missing." : "")),
      h("a", { cls: "btn wide", target: "_blank", rel: "noopener", href: mapsSearch(shown.text, at, map.zoom()) }, "Compare in Google Maps"),
      list.map(p => h("div", { cls: "row" + (isHidden(p) ? " off" : "") },
        h("button", { cls: "grow", onclick: () => map.go(p.at, 14, pad()) }, p.name, h("small", {}, p.reviews != null ? [p.type, `${p.rating ?? "–"} stars`, `${p.reviews.toLocaleString()} reviews`].filter(Boolean).join(", ") : "OpenStreetMap")),
        h("a", { href: mapsPlace(p), target: "_blank", rel: "noopener", cls: "soft", style: "padding:14px 4px" }, "Open"),
        toggle(!isHidden(p), () => { const v = S.hidden[shown.kind] ||= []; const i = v.indexOf(p.id); i < 0 ? v.push(p.id) : v.splice(i, 1); save(); render(); draw(); }, "Count " + p.name)))],
  ];
}

// ---------- game tab, admin, sharing
const old = a => /^\d{8}$/.test(a.through) && a.through < new Date().toISOString().slice(0, 10).replace(/-/g, "");
const BAY = ["Alameda", "Contra Costa", "Marin", "Napa", "San Francisco", "San Mateo", "Santa Clara", "Solano", "Sonoma"];
const areaText = g => g.area === "cities" ? (g.cities.length ? g.cities.join(", ") : "No cities chosen yet") : g.area === "counties" ? (g.counties.length ? g.counties.map(c => c + " County").join(", ") : "No counties chosen yet") : g.area === "draw" ? "A drawn area" : "The whole Bay Area";
const setGame = patch => { Object.assign(S.game, patch); newGameArea(); recompute(); render(); };
let cityFilter = "";
function gameTab() {
  const g = S.game, s = SIZES[g.size];
  return [
    h("h2", {}, ADMIN ? "Set up the game" : g.name),
    ADMIN ? adminView(g) : h("p", {}, `${areaText(g)}. ${s.label} game, ${milesText(s.zone)} hiding zones, ${field.size.toLocaleString()} hiding stops.`),
    h("h3", {}, ADMIN ? "Invite" : "Share with other seekers"),
    h("p", { cls: "soft" }, ADMIN ? "Friends who open the invite get this map and these lines, ready to play." : "Sends the map and every question so far. It is a copy, so share again after new answers."),
    ADMIN && btn("Copy invite link", () => share(true), "main wide"),
    ADMIN && h("p", { cls: "soft", style: "margin-top:12px" }, "Playing too? The game link also carries every question so far."),
    btn("Copy game link", () => share(false), ADMIN ? "wide" : "main wide"),
    h("h3", {}, "Google Maps key (optional)"),
    h("p", { cls: "soft" }, S.key && map?.kind === "google" ? "Google Maps is on." : S.key ? "Google refused this key. Check that it allows this website and that both APIs are on, then paste it again." : "Have your own key? Paste it to use Google's map and place searches. It stays on this phone and is never put in links."),
    h("input", { type: "password", autocomplete: "off", placeholder: "Paste a key", value: S.key, "aria-label": "Google Maps key", onchange: e => { S.key = e.target.value.trim(); S.badKey = null; save(); location.reload(); } }),
    h("h3", {}, "Start over"), btn("Clear all questions", () => { const old = S.qs; S.qs = []; recompute(); render(); toast(`Cleared ${old.length} questions`); }, "bad wide"),
    h("h3", {}, "About the data"),
    h("p", { cls: "soft" }, "Lines and stops are from each agency's published schedule. " + agencies.filter(a => a.through === "state").map(a => a.name).join(", ") + " come from Caltrans's statewide transit dataset (CC BY)."),
    agencies.some(old) && h("p", { cls: "bad" }, "Past their end date, so check for changes: " + agencies.filter(old).map(a => a.name).join(", ") + "."),
    h("p", { cls: "soft" }, "Muni data: Reproduced with permission granted by the City and County of San Francisco. The information has been provided by means of a nonexclusive, limited, and revocable license granted by the City and County of San Francisco. The City and County of San Francisco does not guarantee the accuracy, adequacy, completeness or usefulness of any information. The City and County of San Francisco provides this information \"as is,\" without warranty of any kind, express or implied, including but not limited to warranties of merchantability or fitness for a particular purpose, and assumes no responsibility for anyone's use of the information."),
    h("p", { cls: "soft" }, "Offline places © OpenStreetMap contributors. Borders: US Census Bureau. A fan project, not affiliated with Jet Lag: The Game or any transit agency."),
  ];
}
function adminView(g) {
  const play = inPlay(), cities = h("div", { cls: "chips" });
  const fill = () => cities.replaceChildren(...borders.city.map(c => c.name).sort().filter(n => g.cities.includes(n) || n.toLowerCase().includes(cityFilter.toLowerCase()))
    .map(n => chip(n, g.cities.includes(n), () => { setGame({ cities: g.cities.includes(n) ? g.cities.filter(x => x !== n) : [...g.cities, n] }); if (S.game.cities.length) frame(field); })));
  fill();
  return [
    h("input", { type: "text", value: g.name, "aria-label": "Game name", onchange: e => setGame({ name: e.target.value || "Bay Area" }) }),
    h("h3", {}, "Game map"),
    h("div", { cls: "chips" }, [["counties", "Counties"], ["cities", "Cities"], ["draw", "Draw it"], ["all", "Whole Bay Area"]].map(([id, l]) => chip(l, g.area === id, () => setGame({ area: id })))),
    g.area === "counties" && h("div", { cls: "chips" }, BAY.map(n => chip(n, g.counties.includes(n), () => {
      setGame({ counties: g.counties.includes(n) ? g.counties.filter(x => x !== n) : [...g.counties, n] }); if (S.game.counties.length) frame(field); }))),
    g.area === "cities" && [h("input", { type: "search", placeholder: "Find a city", value: cityFilter, oninput: e => { cityFilter = e.target.value; fill(); } }), cities],
    g.area === "draw" && btn(g.polygon.length ? "Edit the drawn area" : "Draw the area", () => drawShape(g.polygon, p => { setGame({ polygon: p }); frame(field); }), "wide"),
    h("p", {}, `${field.size.toLocaleString()} hiding stops in this map`),
    h("h3", {}, "Size"), h("div", { cls: "chips" }, Object.entries(SIZES).map(([id, s]) => chip(s.label, g.size === id, () => setGame({ size: id })))),
    h("p", { cls: "soft" }, `${milesText(SIZES[g.size].zone)} hiding zones`),
    h("h3", {}, "Lines the hider can use"), lineGroups(play, v => setGame({ lines: v })),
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
  $("#top").replaceChildren(h("b", {}, alive.size.toLocaleString()), h("span", {}, `of ${field.size.toLocaleString()} stops possible`), h("span", { cls: "right" }, ADMIN ? "Admin" : S.game.name));
}
const TABS = [["ask", "Ask", askTab], ["lines", "Lines", linesTab], ["places", "Places", placesTab], ["game", "Game", gameTab]];
let last = "";
function render() {
  $("#tabs").replaceChildren(...TABS.map(([id, label]) => h("button", { "aria-current": String(tab === id), onclick: () => { tab = id; view = null; draft = null; focus = null; tapped = null; if (pad() < 100 && innerWidth < 800) snapTo(1); render(); draw(); } }, label)));
  const body = $("#body"), at = [tab, view, focus, draft?.q.id].join(), keep = at === last ? body.scrollTop : 0; last = at;
  body.replaceChildren(...[view === "draft" ? draftView() : TABS.find(t => t[0] === tab)[2]()].flat(9).filter(x => x != null && x !== false && x !== 0 && x !== ""));
  body.scrollTop = keep;
}
const SNAPS = [24, .44, .84];
function snapTo(i) { document.documentElement.style.setProperty("--sheet", i ? Math.round(SNAPS[i] * innerHeight) + "px" : SNAPS[0] + "px"); }
function grabbing() {
  const g = $("#grab"), sheet = $("#sheet"); let y0, h0, moved;
  g.onpointerdown = e => { y0 = e.clientY; h0 = sheet.offsetHeight; moved = false; g.setPointerCapture(e.pointerId); sheet.classList.add("drag"); };
  g.onpointermove = e => { if (y0 == null) return; if (Math.abs(e.clientY - y0) > 5) moved = true; document.documentElement.style.setProperty("--sheet", Math.max(24, Math.min(innerHeight * .88, h0 + y0 - e.clientY)) + "px"); };
  g.onpointerup = g.onpointercancel = () => {
    if (y0 == null) return; y0 = null; sheet.classList.remove("drag");
    const px = SNAPS.map((s, i) => i ? s * innerHeight : s), now = sheet.offsetHeight;
    snapTo(moved ? px.map((p, i) => [Math.abs(p - now), i]).sort((a, b) => a[0] - b[0])[0][1] : h0 < 100 ? 1 : 0);
  };
}
function onTap(at, hit) {
  if (picking) return;
  const o = hit?.object, id = hit?.layer?.id;
  if (id === "stops" && view !== "draft") return openStop(o);
  if (id === "places") return toast(o.name);
}
const icon = d => { const t = document.createElement("template"); t.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">${d}</svg>`; return t.content.firstChild; };

async function start() {
  snapTo(1); grabbing(); performance.mark("start");
  $("#body").append(h("h2", {}, "Loading the map…"));
  try { await Promise.all([loadData(), openLink()]); } catch (e) { console.error(e); $("#body").replaceChildren(h("h2", {}, "The map data did not load"), h("p", {}, "Check your connection, then reload.")); return; }
  performance.measure("data", "start");
  newGameArea();
  if (ADMIN) tab = "game";
  addEventListener("google-key-refused", () => {   // go back to the open map rather than leave a dead one
    S.badKey = S.key; save(); location.reload();
  });
  map = await createMap($("#map"), S.key === S.badKey ? "" : S.key, { tap: onTap, error: toast, move: () => { if (picking?.onMove) picking.onMove(map.center()); draw(); } });
  $("#fabs").replaceChildren(
    h("button", { "aria-label": "Show what is left", onclick: () => frame(alive) }, icon('<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>')),
    h("button", { "aria-label": "My location", onclick: () => locate(p => map.go(p, 14, pad())) }, icon('<circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>')));
  recompute(); render(); performance.measure("ready", "start");
  if (S.game.area !== "all") frame(field); else map.go([37.79, -122.33], 11, pad());
  setInterval(() => document.querySelectorAll("[data-clock]").forEach(el => { const q = S.qs.find(x => x.id === el.dataset.clock); if (q) el.textContent = clock(q); }), 1000);
  addEventListener("hashchange", async () => { await openLink(); newGameArea(); recompute(); render(); });
  if ("serviceWorker" in navigator && location.hostname !== "localhost") navigator.serviceWorker.register("sw.js");
}
start();
