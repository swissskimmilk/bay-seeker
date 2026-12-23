// One small interface over two base maps. All of our own drawing is deck.gl
// layers, so it looks the same on both. Google's terms only allow its places
// on its own map, hence the switch.
import { BOX } from "./geo.js";
const SHARP = Math.min(window.devicePixelRatio || 1, 2);   // 3x screens cost over twice the memory for little gain
const START = { lat: 37.79, lon: -122.32, zoom: 10.3 };

export async function createMap(el, key, on) {
  if (key) {
    try { return await googleMap(el, key, on); }
    catch (e) { el.replaceChildren(); on.error("Google Maps did not load: " + e.message); }
  }
  return openMap(el, on);
}

const styleUrl = () => `https://tiles.openfreemap.org/styles/${isDark() ? "fiord" : "positron"}`;
function openMap(el, on) {
  const map = new maplibregl.Map({
    container: el, style: styleUrl(), center: [START.lon, START.lat], zoom: START.zoom,
    minZoom: 7, maxZoom: 19, dragRotate: false, pitchWithRotate: false, attributionControl: false, pixelRatio: SHARP, fadeDuration: 0,
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.AttributionControl({ compact: true }), "top-left");
  map.once("load", () => el.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"));
  map.on("style.load", () => {
    for (const l of map.getStyle().layers) {
      if (l.type === "fill" && /water/.test(l.id)) map.setPaintProperty(l.id, "fill-color", isDark() ? "#141a45" : "#bfd9ea");
      if (l.type === "fill" && /park|wood/.test(l.id)) map.setPaintProperty(l.id, "fill-color", isDark() ? "#3b5560" : "#dcebd8");
    }
  });
  const overlay = new deck.MapboxOverlay({ interleaved: false, layers: [], pickingRadius: 14, useDevicePixels: SHARP });
  map.addControl(overlay);
  el.addEventListener("webglcontextlost", () => on.lost(), true);
  map.on("click", e => on.tap([e.lngLat.lat, e.lngLat.lng], overlay.pickObject({ x: e.point.x, y: e.point.y, radius: 14 })));
  map.on("moveend", () => on.move());
  return {
    kind: "open",
    theme: () => map.setStyle(styleUrl()),
    draw: layers => overlay.setProps({ layers }),
    center: () => { const c = map.getCenter(); return [c.lat, c.lng]; },
    bounds: () => { const b = map.getBounds(); return [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()]; },
    zoom: () => map.getZoom() + 1,           // MapLibre counts zoom one lower than Google
    go: ([lat, lon], zoom, pad) => map.easeTo({ center: [lon, lat], zoom: zoom - 1, offset: [0, (60 - pad) / 2], duration: 500 }),
    fit: ([s, w, n, e], pad) => { map.fitBounds([[w, s], [e, n]], { padding: { top: 80, left: 30, right: 30, bottom: pad + 30 }, maxZoom: 15, duration: 500 }); },
  };
}

function loadGoogle(key) {
  return new Promise((ok, fail) => {
    window.gm_authFailure = () => window.dispatchEvent(new Event("google-key-refused"));
    window.googleReady = ok;
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&callback=googleReady`;
    s.onerror = () => fail(new Error("no connection"));
    document.head.append(s);
    setTimeout(() => fail(new Error("timed out")), 25000);
  });
}

async function googleMap(box, key, on) {
  const el = box.appendChild(document.createElement("div"));   // Google overrides its container's positioning
  el.style.height = "100%";
  await loadGoogle(key);
  const map = new google.maps.Map(el, {
    center: { lat: START.lat, lng: START.lon }, zoom: START.zoom + 1, minZoom: 8, disableDefaultUI: true,
    gestureHandling: "greedy", clickableIcons: false, isFractionalZoomEnabled: true,
    colorScheme: isDark() ? "DARK" : "LIGHT",
    styles: isDark() ? [] : [{ stylers: [{ saturation: -65 }, { lightness: 12 }] }, { featureType: "poi.business", stylers: [{ visibility: "off" }] },
             { featureType: "transit", stylers: [{ visibility: "off" }] }],
  });
  const overlay = new deck.GoogleMapsOverlay({ layers: [], pickingRadius: 14, useDevicePixels: SHARP });
  overlay.setMap(map);
  el.addEventListener("webglcontextlost", () => on.lost(), true);
  map.addListener("click", e => {
    // pixel position of the tap, for picking
    const scale = 2 ** map.getZoom(), pr = map.getProjection(), b = map.getBounds();
    const p = pr.fromLatLngToPoint(e.latLng), ne = pr.fromLatLngToPoint(b.getNorthEast()), sw = pr.fromLatLngToPoint(b.getSouthWest());
    const x = (p.x - sw.x) * scale, y = (p.y - ne.y) * scale;
    on.tap([e.latLng.lat(), e.latLng.lng()], overlay.pickObject({ x, y, radius: 14 }));
  });
  let last = "";   // our own redraws also end in "idle", so only pass on real moves
  map.addListener("idle", () => { const now = map.getCenter() + "/" + map.getZoom(); if (now !== last) { last = now; on.move(); } });
  return {
    kind: "google",
    theme: () => location.reload(),     // Google sets its colors only once
    draw: layers => overlay.setProps({ layers }),
    center: () => { const c = map.getCenter(); return [c.lat(), c.lng()]; },
    bounds: () => { const b = map.getBounds(); return b ? [b.getSouthWest().lat(), b.getSouthWest().lng(), b.getNorthEast().lat(), b.getNorthEast().lng()] : boxBounds; },
    zoom: () => map.getZoom(),
    go: ([lat, lon], zoom, pad) => { map.setZoom(zoom); map.setCenter({ lat, lng: lon }); map.panBy(0, (pad - 60) / 2); },
    fit: ([s, w, n, e], pad) => map.fitBounds({ south: s, west: w, north: n, east: e }, { top: 80, left: 30, right: 30, bottom: pad + 30 }),
  };
}
export const boxBounds = [BOX.s, BOX.w, BOX.n, BOX.e];
