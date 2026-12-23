// Place searches: Google Places when there is a key, OpenStreetMap otherwise.
import { BOX } from "./geo.js";

const URL_ = "https://places.googleapis.com/v1/places:searchText";
const FIELDS = "nextPageToken,places.id,places.displayName,places.location,places.userRatingCount,places.rating,places.businessStatus,places.primaryTypeDisplayName";
const MAX_CALLS = 24;          // per search; dense kinds (parks) get split into tiles
const memory = new Map();      // Google results stay in memory only, per its terms

export async function search(key, text, osm) {
  if (!key && !osm) throw new Error("There is no offline list for this yet. Add a Google key under Game to search for it.");
  if (!key) return { source: "osm", list: osm || [], capped: false };
  const id = text.trim().toLowerCase();
  if (!memory.has(id)) memory.set(id, await google(key, id));
  return memory.get(id);
}

async function google(key, text) {
  const found = new Map(), queue = [[BOX, 0]];
  let calls = 0, capped = false;
  while (queue.length) {
    const [box, depth] = queue.shift();
    let token, count = 0;
    do {
      if (calls >= MAX_CALLS) { capped = true; break; }
      calls++;
      const res = await fetch(URL_, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELDS },
        body: JSON.stringify({
          textQuery: text, pageSize: 20, languageCode: "en", regionCode: "US", ...(token && { pageToken: token }),
          locationRestriction: { rectangle: { low: { latitude: box.s, longitude: box.w }, high: { latitude: box.n, longitude: box.e } } },
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error?.message || `Google returned ${res.status}`);
      for (const p of body.places || []) {
        count++;
        if (p.businessStatus === "CLOSED_PERMANENTLY") continue;
        found.set(p.id, { id: p.id, name: p.displayName?.text || "Unnamed", at: [p.location.latitude, p.location.longitude],
          reviews: p.userRatingCount || 0, rating: p.rating, type: p.primaryTypeDisplayName?.text });
      }
      token = body.nextPageToken;
    } while (token);
    // Google stops at 60 results, so a full answer means there may be more: split the box.
    if (count >= 60) {
      if (depth >= 3) { capped = true; continue; }
      const y = (box.s + box.n) / 2, x = (box.w + box.e) / 2;
      for (const [s, n] of [[box.s, y], [y, box.n]]) for (const [w, e] of [[box.w, x], [x, box.e]]) queue.push([{ s, w, n, e }, depth + 1]);
    }
  }
  return { source: "google", list: [...found.values()], capped };
}

export const mapsSearch = (text, [lat, lon], zoom) =>
  `https://www.google.com/maps/search/${encodeURIComponent(text)}/@${lat.toFixed(5)},${lon.toFixed(5)},${Math.round(zoom)}z`;
export const mapsPlace = p =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name)}` +
  (p.id.startsWith("osm:") ? `%20${p.at[0]},${p.at[1]}` : `&query_place_id=${encodeURIComponent(p.id)}`);
