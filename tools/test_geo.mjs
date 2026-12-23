// node tools/test_geo.mjs : checks each question's drawn area against the rule worked out directly.
import { createRequire } from "node:module";
import assert from "node:assert";
import fs from "node:fs";
globalThis.polygonClipping = createRequire(import.meta.url)("../vendor/polygon-clipping.umd.min.js");
const g = await import("../js/geo.js"), Q = await import("../js/questions.js");
const osm = JSON.parse(fs.readFileSync(new URL("../data/places.json", import.meta.url)));
const borders = JSON.parse(fs.readFileSync(new URL("../data/borders.json", import.meta.url)));
let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const pt = () => [37 + rnd() * 1.55, -123 + rnd() * 1.4];
const near = (p, ps) => ps.reduce((a, b) => g.distance(p, a.at) <= g.distance(p, b.at) ? a : b);
const M = g.MILE; let checks = 0, skipped = 0;
function check(q, truth, margin) {
  const area = Q.effect(q, borders).area(g.wholeArea());
  for (let i = 0; i < 400; i++) {
    const p = pt();
    if (margin(p) < .05) { skipped++; continue; }   // within 50 m of the edge
    assert.equal(g.contains(area, g.toPlane(p)), truth(p), `${JSON.stringify({ ...q, places: 0 })} at ${p}`); checks++;
  }
}
for (let i = 0; i < 60; i++) assert(Math.abs(g.distance(pt(), pt())) < 200);
for (let i = 0; i < 25; i++) {
  const at = pt(), to = pt(), miles = Q.RADII[i % 6];
  for (const answer of ["yes", "no"]) check({ type: "radar", at, miles, answer }, p => (g.distance(p, at) < miles * M) === (answer === "yes"), p => Math.abs(g.distance(p, at) - miles * M));
  for (const answer of ["hotter", "colder"]) check({ type: "thermo", at, to, answer }, p => (g.distance(p, to) < g.distance(p, at)) === (answer === "hotter"), p => Math.abs(g.distance(p, to) - g.distance(p, at)));
  const kinds = Object.keys(osm), kind = kinds[i % kinds.length], places = osm[kind].map((r, j) => ({ id: "osm:" + j, name: r[0], at: [r[1], r[2]] }));
  if (places.length < 2) continue;
  const mine = near(at, places), d = g.distance(at, mine.at), rest = places.filter(x => x !== mine);
  const gap = p => Math.abs(g.distance(p, mine.at) - Math.min(...rest.map(x => g.distance(p, x.at))));
  check({ type: "match", kind, places, at, answer: "yes" }, p => near(p, places) === mine, gap);
  if (i < 12 && places.length < 400) check({ type: "measure", kind, places, at, answer: "closer" }, p => g.distance(p, near(p, places).at) < d, p => Math.abs(g.distance(p, near(p, places).at) - d));
  const reach = Q.within(at, places, 15);
  if (reach.length > 1) check({ type: "tentacle", miles: 15, places, at, answer: reach[0].id }, p => g.distance(p, at) < 15 * M && near(p, reach) === reach[0],
    p => Math.min(Math.abs(g.distance(p, at) - 15 * M), Math.abs(g.distance(p, reach[0].at) - Math.min(...reach.slice(1).map(x => g.distance(p, x.at))))));
}
assert.equal(Q.borderAt(borders.city, [37.8715, -122.273]).name, "Berkeley");
assert.equal(Q.borderAt(borders.county, [37.7793, -122.4193]).name, "San Francisco");
console.log(`ok: ${checks} points agree (${skipped} within 50 m of an edge skipped)`);
