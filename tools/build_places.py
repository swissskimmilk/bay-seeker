"""Fallback places (OpenStreetMap) and city/county borders (US Census) -> data/.

Used when no Google key is set, and offline.  python tools/build_places.py
"""
import json, sys, time, urllib.parse, urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data"
S, W, N, E = 36.95, -123.1, 38.6, -121.5      # keep in step with js/geo.js
SERVER = "https://overpass-api.de/api/interpreter"
KINDS = {      # kind: tags that must all match (None = any value)
    "airport": [("aeroway", "aerodrome"), ("iata", None)],
    "park": [("leisure", "park")],
    "mountain": [("natural", "peak")],
    "amusement": [("tourism", "theme_park")],
    "zoo": [("tourism", "zoo")],
    "aquarium": [("tourism", "aquarium")],
    "golf": [("leisure", "golf_course")],
    "museum": [("tourism", "museum")],
    "cinema": [("amenity", "cinema")],
    "hospital": [("amenity", "hospital")],
    "library": [("amenity", "library")],
    "consulate": [("diplomatic", "consulate")],
}


def get(url, data=None):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": "hideseek-map-builder/1.0"})
    with urllib.request.urlopen(req, timeout=180) as r:
        return json.load(r)


def places(kinds):
    """One request for everything, since the public servers are often full."""
    parts = "".join("nwr" + "".join(f'["{k}"="{v}"]' if v else f'["{k}"]' for k, v in KINDS[kind]) + '["name"];' for kind in kinds)
    q = f"[out:json][timeout:90][bbox:{S},{W},{N},{E}];({parts});out center tags;"
    for attempt in range(7):
        try:
            ans = get(SERVER, urllib.parse.urlencode({"data": q}).encode())
            if ans.get("remark") or not ans["elements"]:
                raise ValueError(ans.get("remark") or "empty answer")
            break
        except Exception as e:
            print("server busy:", str(e)[:80], flush=True)
            time.sleep(5 * 2 ** attempt)
    else:
        raise SystemExit("OpenStreetMap's server stayed busy; the earlier places were kept")
    path = OUT / "places.json"
    out = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    for kind in kinds:
        seen = {}
        for e in ans["elements"]:
            t, c = e["tags"], e.get("center", e)
            if all(k in t and v in (None, t[k]) for k, v in KINDS[kind]):
                name = t.get("name:en") or t["name"]
                seen.setdefault((name, round(c["lat"], 3), round(c["lon"], 3)), [name, round(c["lat"], 5), round(c["lon"], 5)])
        out[kind] = sorted(seen.values())
        print(kind, len(out[kind]))
    curate(out)
    path.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")


def curate(out):
    """Apply tools/curated.json. A fourth value of 1 means listed but off by default."""
    for kind, c in json.loads(Path(__file__).with_name("curated.json").read_text(encoding="utf-8")).items():
        if kind.startswith("_") or kind not in out:
            continue
        names = {r[0] for r in out[kind]}
        gone = [n for n in c.get("off", []) + c.get("only", []) if n not in names]
        if gone:
            print("curated names no longer in", kind + ":", gone)
        added = {r[0] for r in c.get("add", [])}
        rows = [r[:3] + ([1] if r[0] in c.get("off", []) else []) for r in out[kind]
                if r[0] not in added and (r[0] in c["only"] if "only" in c else True)]
        out[kind] = sorted(rows + [r[:3] + ([1] if r[3] else []) for r in c.get("add", [])])


def borders():
    out = {}
    base = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Current/MapServer"
    for kind, layer in (("county", 82), ("city", 28)):
        q = urllib.parse.urlencode({
            "where": "1=1", "geometry": f"{W},{S},{E},{N}", "geometryType": "esriGeometryEnvelope",
            "inSR": 4326, "outSR": 4326, "spatialRel": "esriSpatialRelIntersects", "outFields": "BASENAME",
            "geometryPrecision": 5, "maxAllowableOffset": 0.0002, "f": "geojson"})
        feats = get(f"{base}/{layer}/query?{q}")["features"]
        out[kind] = [{"name": f["properties"]["BASENAME"],
                      "polys": [f["geometry"]["coordinates"]] if f["geometry"]["type"] == "Polygon"
                      else f["geometry"]["coordinates"]} for f in feats]
        print(kind, len(feats), [f["name"] for f in out[kind]][:12])
    (OUT / "borders.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    if sys.argv[1:] == ["curate"]:       # just reapply curated.json, no download
        path = OUT / "places.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        curate(data)
        path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
        raise SystemExit
    if not sys.argv[1:]:
        borders()
    places(sys.argv[1:] or list(KINDS))
