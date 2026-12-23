// node tools/bench.mjs [area]: times every question option over a whole game map.
import fs from "node:fs"; import { createRequire } from "node:module";
globalThis.polygonClipping = createRequire(import.meta.url)("../vendor/polygon-clipping.umd.min.js");
const g = await import("../js/geo.js"), Q = await import("../js/questions.js");
const J = f => JSON.parse(fs.readFileSync(new URL("../data/" + f, import.meta.url)));
const osm = J("places.json"), borders = J("borders.json"), stops = J("agencies.json").flatMap(a => J(a.key + ".json").stops.map(s => ({ xy: g.toPlane([s[1], s[2]]) })));
const base = g.wholeArea(), only = process.argv[2];
for (const at of [[37.8044, -122.2712], [37.6, -121.9]]) for (const type of ["match", "measure", "tentacle"]) for (const kind in osm) {
  if (only && only !== type) continue;
  const places = osm[kind].map((r, i) => ({ id: "p" + i, name: r[0], at: [r[1], r[2]] })), miles = 15;
  const answers = type === "tentacle" ? (["zoo", "aquarium", "amusement"].includes(kind) ? [...Q.within(at, places, miles).map(p => p.id), "none"] : []) : Q.TYPES[type].answers.map(a => a[0]);
  const t = performance.now(); let note = "", edges = 0, tg = 0;
  try { for (const answer of answers) { const a = Q.effect({ type, kind, places, at, miles, answer }, borders).area(base); const t2 = performance.now(); edges += a.flat(2).length; stops.filter(s => g.touches(a, s.xy, .4)); tg += performance.now() - t2; } }
  catch (e) { note = "THROWS " + e.message.slice(0, 80); }
  const ms = performance.now() - t; if (ms > 150 || note) console.log(type, kind, places.length, "places", Math.round(ms) + "ms", "(stops " + Math.round(tg) + "ms)", edges, "edges", note);
}
console.log("done");
