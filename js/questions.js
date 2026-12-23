// The question categories and what each answer rules out.
import { MILE, distance, circle, nearestCell, circlesUnion, both, minus, areaFromPoints, fromLonLatPolys, toPlane, contains } from "./geo.js";

export const PLACE_KINDS = [
  ["aquarium", "Aquarium"], ["zoo", "Zoo"], ["amusement", "Amusement park", "amusement park"],
  ["museum", "Museum"], ["cinema", "Movie theater", "movie theater"], ["golf", "Golf course", "golf course"],
  ["park", "Park"], ["mountain", "Mountain"], ["hospital", "Hospital"], ["library", "Library"],
  ["consulate", "Consulate", "foreign consulate"], ["airport", "Airport", "commercial airport"],
].map(([id, label, search]) => ({ id, label, search: search || id }));
export const kindOf = id => PLACE_KINDS.find(k => k.id === id) || { id, label: id, search: id };

export const SIZES = {
  small: { label: "Small", zone: 0.25, thermo: [0.5, 3], tentacles: [] },
  medium: { label: "Medium", zone: 0.25, thermo: [0.5, 3, 10], tentacles: [1] },
  large: { label: "Large", zone: 0.5, thermo: [0.5, 3, 10, 50], tentacles: [1, 15] },
};
export const TENTACLE_KINDS = { 1: ["museum", "library", "cinema", "hospital"], 15: ["zoo", "aquarium", "amusement"] };
export const RADII = [0.25, 0.5, 1, 3, 5, 10, 25, 50, 100];

export const TYPES = {
  match: { label: "Matching", ask: "Is your nearest ___ the same as mine?", cost: "Draw 3, keep 1", mins: 5, answers: [["yes", "Yes, same"], ["no", "No, different"]] },
  measure: { label: "Measuring", ask: "Are you closer to or further from ___ than me?", cost: "Draw 3, keep 1", mins: 5, answers: [["closer", "Closer"], ["further", "Further"]] },
  radar: { label: "Radar", ask: "Are you within ___ of me?", cost: "Draw 2, keep 1", mins: 5, answers: [["yes", "Yes, inside"], ["no", "No, outside"]] },
  thermo: { label: "Thermometer", ask: "I moved. Am I hotter or colder?", cost: "Draw 2, keep 1", mins: 5, answers: [["hotter", "Hotter"], ["colder", "Colder"]] },
  tentacle: { label: "Tentacles", ask: "Which ___ near me are you closest to?", cost: "Draw 4, keep 2", mins: 5, answers: [] },
  photo: { label: "Photo", ask: "Send me a photo of ___", cost: "Draw 1, keep 1", mins: 10, answers: [["done", "Got it"]] },
  area: { label: "Custom area", ask: "Draw an area and keep or rule it out", cost: "", mins: 0, answers: [["in", "Hider is inside"], ["out", "Hider is outside"]] },
};

export function nearest(at, places) {
  let best = null, d = Infinity;
  for (const p of places || []) {
    const k = distance(at, p.at);
    if (k < d) { d = k; best = p; }
  }
  return best && { place: best, km: d };
}
export const within = (at, places, miles) => (places || []).filter(p => distance(at, p.at) <= miles * MILE);

export function borderAt(list, at) {
  const p = toPlane(at);
  return (list || []).find(b => contains(fromLonLatPolys(b.polys), p));
}

// null: no effect on the map. Otherwise { area(region) } and/or { stop(stop) }.
export function effect(q, borders) {
  if (!q.answer || q.off) return null;
  const keep = (shape, yes) => ({ area: r => (yes ? both(r, shape) : minus(r, shape)) });
  switch (q.type) {
    case "radar": return keep(circle(q.at, q.miles * MILE), q.answer === "yes");
    case "thermo": return q.to && keep(nearestCell(q.to, [q.at]), q.answer === "hotter");
    case "area": return q.points?.length > 2 ? keep(areaFromPoints(q.points), q.answer === "in") : null;
    case "match": {
      if (q.kind === "line") return { stop: s => s.lines.includes(q.line) === (q.answer === "yes") };
      if (q.kind === "city" || q.kind === "county") {
        const b = borderAt(borders[q.kind], q.at);
        return b ? keep(fromLonLatPolys(b.polys), q.answer === "yes") : null;
      }
      const n = nearest(q.at, q.places);
      return n && keep(nearestCell(n.place.at, q.places.filter(p => p !== n.place).map(p => p.at)), q.answer === "yes");
    }
    case "measure": {
      const n = nearest(q.at, q.places);
      return n && keep(circlesUnion(q.places.map(p => p.at), Math.max(n.km, .005)), q.answer === "closer");
    }
    case "tentacle": {
      const reach = circle(q.at, q.miles * MILE);
      if (q.answer === "none") return keep(reach, false);
      const near = within(q.at, q.places, q.miles), hit = near.find(p => p.id === q.answer);
      return hit ? keep(both(reach, nearestCell(hit.at, near.filter(p => p !== hit).map(p => p.at))), true) : null;
    }
  }
  return null;
}

export const milesText = m => (m === 0.25 ? "¼ mile" : m === 0.5 ? "½ mile" : m === 1 ? "1 mile" : `${+m.toFixed(2)} miles`);

export function describe(q, lineName = x => x) {
  const k = q.kind && kindOf(q.kind).label.toLowerCase();
  switch (q.type) {
    case "radar": return `Within ${milesText(q.miles)}`;
    case "thermo": return q.to ? `Moved ${milesText(distance(q.at, q.to) / MILE)}` : "Moved";
    case "match": return q.kind === "line" ? `Same line: ${lineName(q.line)}` : q.kind === "city" || q.kind === "county" ? `Same ${q.kind}` : `Same nearest ${k}`;
    case "measure": return q.kind === "bart" ? "Distance to a BART station" : `Distance to nearest ${k}`;
    case "tentacle": return `Closest ${k}, ${milesText(q.miles)} reach`;
    default: return q.note || TYPES[q.type].label;
  }
}

export function answerText(q) {
  if (!q.answer) return "Waiting for an answer";
  if (q.type === "tentacle") return q.answer === "none" ? "Not within reach" : q.places.find(p => p.id === q.answer)?.name || "Chosen place";
  return TYPES[q.type].answers.find(a => a[0] === q.answer)?.[1] || q.answer;
}
