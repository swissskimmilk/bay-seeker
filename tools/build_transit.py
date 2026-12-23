"""Download every Bay Area transit feed and write compact JSON to data/.

Standard library only.  python tools/build_transit.py [agency ...]
"""
import csv, io, json, math, re, sys, time, urllib.parse, urllib.request, zipfile
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data"
AC_PAGE = "https://www.actransit.org/data-api-resource-center"
TRI = "https://data.trilliumtransit.com/gtfs/{0}-ca-us/{0}-ca-us.zip"
MIRROR = "https://storage.googleapis.com/storage/v1/b/mdb-latest/o/{}.zip?alt=media"
STATE = "https://caltrans-gis.dot.ca.gov/arcgis/rest/services/CHrailroad/CA_Transit_{}/FeatureServer/0/query"
# key, name, region, source, fallback colour. A source of "state:<agency>" is Caltrans's
# statewide dataset, for operators whose own feed sits behind a 511.org key.
FEEDS = [
    ("bart", "BART", "Trains", "https://www.bart.gov/dev/schedules/google_transit.zip", "0099cc"),
    ("caltrain", "Caltrain", "Trains", TRI.format("caltrain"), "c8102e"),
    ("smart", "SMART", "Trains", TRI.format("smart"), "00704a"),
    ("capitol", "Capitol Corridor", "Trains", "https://www.capitolcorridor.org/googletransit/GTFS.zip", "00558c"),
    ("ace", "ACE", "Trains", MIRROR.format("us-california-altamont-corridor-express-gtfs-1133"), "6a2c91"),
    ("muni", "Muni", "San Francisco", "https://muni-gtfs.apps.sfmta.com/data/muni_gtfs-current.zip", "005b95"),
    ("missionbay", "Mission Bay Shuttle", "San Francisco", TRI.format("missionbaytma"), "2074dd"),
    ("sfbayferry", "SF Bay Ferry", "Ferries and Golden Gate", "https://gtfs.sanfranciscobayferry.com/gtfs.zip", "0072ce"),
    ("ggt", "Golden Gate", "Ferries and Golden Gate", "https://realtime.goldengate.org/gtfsstatic/GTFSTransitData.zip", "3366ff"),
    ("ac", "AC Transit", "East Bay", "ac", "2b589c"),
    ("dumbarton", "Dumbarton Express", "East Bay", "state:Alameda-Contra Costa Transit District:DB", "00695c"),
    ("emery", "Emery Go-Round", "East Bay", "https://emerygoround.com/data/emerygoround-ca-us.zip", "7a219e"),
    ("unioncity", "Union City Transit", "East Bay", "state:City of Union City", "3a8f59"),
    ("cccta", "County Connection", "East Bay", "state:Central Contra Costa Transit Authority", "006493"),
    ("tridelta", "Tri Delta Transit", "East Bay", "state:Eastern Contra Costa Transit Authority", "8a5a00"),
    ("westcat", "WestCAT", "East Bay", TRI.format("westcat"), "652d90"),
    ("wheels", "Wheels", "East Bay", "state:Livermore-Amador Valley Transit Authority", "b3322c"),
    ("samtrans", "SamTrans", "Peninsula and South Bay", "state:San Mateo County Transit District", "c1272d"),
    ("vta", "VTA", "Peninsula and South Bay", "https://gtfs.vta.org/gtfs_vta.zip", "0a7abf"),
    ("southcity", "South City Shuttle", "Peninsula and South Bay", "state:City of South San Francisco", "2e7d32"),
    ("commute", "Commute.org", "Peninsula and South Bay", TRI.format("commute"), "82009c"),
    ("marguerite", "Stanford Marguerite", "Peninsula and South Bay", "https://transportation-forms.stanford.edu/google/google_transit.zip", "8c1515"),
    ("mvgo", "MVgo", "Peninsula and South Bay", "https://gtfs.mvgo.org/gtfs.zip", "1f51ff"),
    ("mvshuttle", "Mountain View Shuttle", "Peninsula and South Bay", "https://gtfs.mvcommunityshuttle.com/gtfs.zip", "c62f17"),
    ("marin", "Marin Transit", "North Bay", "https://marintransit.gov/data/google_transit.zip", "0089d0"),
    ("sonoma", "Sonoma County Transit", "North Bay", "state:Sonoma County Transit Schedule", "67686b"),
    ("santarosa", "Santa Rosa CityBus", "North Bay", "state:City of Santa Rosa", "a14a00"),
    ("petaluma", "Petaluma Transit", "North Bay", "state:City of Petaluma", "00695c"),
    ("vine", "Napa Vine", "North Bay", TRI.format("vinetransit"), "7b1e3a"),
    ("soltrans", "SolTrans", "North Bay", "https://soltrans.connexionz.net/rtt/public/resource/gtfs.zip", "592e91"),
    ("fast", "Fairfield FAST", "North Bay", "state:City of Fairfield", "2b579a"),
    ("vacaville", "Vacaville City Coach", "North Bay", "state:City of Vacaville", "2e7d32"),
]
SHUTTLES = {"missionbay", "emery", "southcity", "commute", "marguerite", "mvgo", "mvshuttle"}
ORDER = {"rail": 0, "metro": 1, "cable": 2, "ferry": 3, "bus": 4, "transbay": 5, "owl": 6, "school": 7, "shuttle": 8}

def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 gtfs-builder"})
    with urllib.request.urlopen(req, timeout=180) as r:
        return r.read()


def ac_url():
    page = fetch(AC_PAGE).decode("utf-8", "replace")
    m = re.search(r'https://api\.actransit\.org/transit/gtfs/download[^"]*', page)
    if not m:
        sys.exit("AC Transit's page no longer links its GTFS download")
    return m.group(0)


def rows(z, name):
    with z.open(name) as f:
        for r in csv.DictReader(io.TextIOWrapper(f, "utf-8-sig", errors="replace")):
            yield {k.strip(): (v or "").strip() for k, v in r.items() if k}


def simplify(pts, tol):
    """Douglas-Peucker, tolerance in metres."""
    kx = 111320 * math.cos(math.radians(37.7))
    p = [(lo * kx, la * 110990) for la, lo in pts]
    keep, stack = {0, len(p) - 1}, [(0, len(p) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = p[a], p[b]
        dx, dy = bx - ax, by - ay
        L = dx * dx + dy * dy
        best, at = tol, None
        for i in range(a + 1, b):
            x, y = p[i]
            t = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / L)) if L else 0
            d = math.hypot(x - ax - t * dx, y - ay - t * dy)
            if d > best:
                best, at = d, i
        if at:
            keep.add(at)
            stack += [(a, at), (at, b)]
    return [pts[i] for i in sorted(keep)]


def build(key, name, blob, color):
    z = zipfile.ZipFile(io.BytesIO(blob))
    stops_raw = {r["stop_id"]: r for r in rows(z, "stops.txt")}
    routes = {r["route_id"]: r for r in rows(z, "routes.txt")}
    if key in ("bart", "capitol"):   # drop bus bridges and connecting coaches
        routes = {i: r for i, r in routes.items() if r["route_type"] != "3"}
    trips = {r["trip_id"]: r for r in rows(z, "trips.txt") if r["route_id"] in routes}
    ends = []
    if "calendar.txt" in z.namelist():
        ends += [r["end_date"] for r in rows(z, "calendar.txt")]
    if not ends:
        ends = [r["date"] for r in rows(z, "calendar_dates.txt")]

    seqs = defaultdict(list)
    for r in rows(z, "stop_times.txt"):
        if r["trip_id"] in trips:
            seqs[r["trip_id"]].append((int(r["stop_sequence"]), r["stop_id"]))

    def station(sid):
        # BART platforms become their station
        return stops_raw[sid].get("parent_station") or sid

    patterns = defaultdict(Counter)   # (route, direction) -> stop tuple -> trips
    heads = defaultdict(Counter)
    shape_ids = defaultdict(Counter)
    for tid, seq in seqs.items():
        t = trips[tid]
        k = (group(key, routes[t["route_id"]]), direction(key, routes[t["route_id"]], t))
        patterns[k][tuple(station(s) for _, s in sorted(seq))] += 1
        heads[k][t.get("trip_headsign", "")] += 1
        shape_ids[k[0]][t.get("shape_id", "")] += 1

    wanted = {s for c in shape_ids.values() for s in c}
    pts = defaultdict(list)
    for r in rows(z, "shapes.txt"):
        if r["shape_id"] in wanted:
            pts[r["shape_id"]].append(
                (float(r["shape_pt_sequence"]), float(r["shape_pt_lat"]), float(r["shape_pt_lon"])))

    out_stops, index = [], {}

    def stop_index(sid):
        if sid not in index:
            s = stops_raw[sid]
            index[sid] = len(out_stops)
            out_stops.append([s["stop_name"], round(float(s["stop_lat"]), 6), round(float(s["stop_lon"]), 6)])
        return index[sid]

    out_routes = []
    by_group = defaultdict(list)
    for r in routes.values():
        by_group[group(key, r)].append(r)
    for g, rs in by_group.items():
        dirs = []
        for k in sorted(k for k in patterns if k[0] == g):
            pats = patterns[k].most_common()
            order = list(dict.fromkeys(pats[0][0]))
            main = set(order)
            # stops only some trips serve, slotted in after the stop they follow
            for pat, _ in pats[1:]:
                prev = None
                for s in pat:
                    if s not in order:
                        order.insert(order.index(prev) + 1 if prev else 0, s)
                    prev = s
            dirs.append({"to": heads[k].most_common(1)[0][0] or stops_raw[order[-1]]["stop_name"],
                         "stops": [stop_index(s) for s in order],
                         "some": [i for i, s in enumerate(order) if s not in main]})
        if not dirs:
            continue
        raw = [[(a, o) for _, a, o in sorted(pts.get(sid, []))] for sid in shape_ids[g]]
        lines = distinct([line for line in raw if len(line) > 1])
        r = rs[0]
        short = g if key == "bart" else r.get("route_short_name") or r.get("route_long_name") or g
        out_routes.append({"id": f"{key}:{g}", "short": short, "name": long_name(key, g, r),
                           "color": "#" + (color if key == "caltrain" else (r.get("route_color") or color).strip().lower()),
                           "kind": kind(key, r), "lines": lines, "dirs": dirs})
    return finish(key, name, max(ends), out_stops, out_routes)


def finish(key, name, through, stops, routes):
    routes.sort(key=lambda r: (ORDER[r["kind"]], natural(r["short"])))
    data = {"key": key, "name": name, "through": through, "stops": stops, "routes": routes}
    path = OUT / f"{key}.json"
    path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    return (f"{name}: {len(routes)} lines, {len(stops)} stops, through {through}, "
            f"{path.stat().st_size / 1024:.0f} KB; {dict(Counter(r['kind'] for r in routes))}")


def state_rows(layer, where):
    """Every row of one Caltrans layer, paged."""
    out = []
    while True:
        q = urllib.parse.urlencode({"where": where, "outFields": "*", "outSR": 4326, "f": "geojson", "orderByFields": "OBJECTID",
                                    "resultOffset": len(out), "resultRecordCount": 1000})
        page = json.loads(fetch(STATE.format(layer) + "?" + q))["features"]
        out += page
        if len(page) < 1000:
            return out


def build_state(key, name, agency, prefix, color):
    """Caltrans gives shapes and the routes at each stop, but no stop order, so
    stops are listed in the order they fall along the line's longest shape."""
    where = f"agency='{agency}'"
    shapes, by_route = defaultdict(list), defaultdict(list)
    meta = {}
    for f in state_rows("Routes", where):
        p, g = f["properties"], f["geometry"]
        if not g or not (p["route_name"] or "").startswith(prefix):
            continue
        meta[p["route_id"]] = p
        parts = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
        shapes[p["route_id"]] += [[(c[1], c[0]) for c in part] for part in parts if len(part) > 1]
    stops, seen = [], {}
    for f in state_rows("Stops", where):
        p, (lon, lat) = f["properties"], f["geometry"]["coordinates"][:2]
        ids = [i.strip() for i in re.split(r"[,;]", p["route_ids_served"] or "") if i.strip() in shapes]
        if not ids:
            continue
        i = seen.setdefault(p["stop_id"], len(stops))
        if i == len(stops):
            stops.append([p["stop_name"], round(lat, 6), round(lon, 6)])
        for r in ids:
            if i not in by_route[r]:
                by_route[r].append(i)
    routes = []
    for rid, p in meta.items():
        if not by_route[rid]:
            continue
        longest = max(shapes[rid], key=len)
        at = lambda i: min(range(len(longest)), key=lambda k: (longest[k][0] - stops[i][1]) ** 2 + (.79 * (longest[k][1] - stops[i][2])) ** 2)
        words = p["route_name"].split(" ", 1)
        short = words[0] if len(words[0]) <= 6 else p["route_name"]
        routes.append({"id": f"{key}:{rid}", "short": short, "name": words[1].strip(" -") if len(words) > 1 and short == words[0] else p["route_name"],
                       "color": "#" + color, "kind": kind(key, {"route_short_name": short, "route_type": str(p["route_type"]), "route_long_name": p["route_name"]}),
                       "lines": distinct(shapes[rid]),
                       "dirs": [{"to": "", "stops": sorted(by_route[rid], key=at), "some": []}]})
    return finish(key, name, "state", stops, routes)


def distinct(shapes):
    """Longest first, leaving out any shape that runs within about 25 m of those kept."""
    kx, ky, cell = 111320 * math.cos(math.radians(37.7)), 110990, 25
    kept, cells = [], set()
    for line in sorted(shapes, key=len, reverse=True):
        walk = []
        for (a1, o1), (a2, o2) in zip(line, line[1:]):
            n = max(1, math.ceil(math.hypot((o2 - o1) * kx, (a2 - a1) * ky) / 12))
            walk += [(round((o1 + (o2 - o1) * k / n) * kx / cell), round((a1 + (a2 - a1) * k / n) * ky / cell)) for k in range(n)]
        if kept and all(p in cells for p in walk):
            continue
        cells.update((x + dx, y + dy) for x, y in walk for dx in (-1, 0, 1) for dy in (-1, 0, 1))
        kept.append([[round(o, 5), round(a, 5)] for a, o in simplify(line, 6)])
    return kept


def natural(s):
    return [int(x) if x.isdigit() else x for x in re.findall(r"\d+|\D+", " " + s)]


def group(key, r):
    # BART publishes one route per direction (Yellow-N, Yellow-S)
    return re.sub(r"-[NS]$", "", r["route_short_name"]) if key == "bart" else r["route_id"]


def direction(key, r, t):
    return r["route_short_name"][-1] if key == "bart" else t.get("direction_id", "0")


BART_NAMES = {"Yellow": "Antioch – SFO / Millbrae", "Orange": "Richmond – Berryessa",
              "Green": "Berryessa – Daly City", "Red": "Richmond – SFO / Millbrae",
              "Blue": "Dublin/Pleasanton – Daly City", "Grey": "Coliseum – Oakland Airport"}


def long_name(key, g, r):
    if key == "bart":
        return BART_NAMES.get(g, r["route_long_name"])
    n = r.get("route_long_name") or r.get("route_short_name") or g
    return re.sub(r"[A-Za-z']+", lambda m: m.group().capitalize(), n) if key == "muni" else n


def kind(key, r):
    s = r.get("route_short_name") or ""
    if key in SHUTTLES:
        return "shuttle"
    if key not in ("bart", "muni", "ac"):
        return {"0": "metro", "1": "rail", "2": "rail", "4": "ferry"}.get(r["route_type"], "bus")
    if key == "bart":
        return "rail"
    if key == "muni":
        if s in ("CA", "PH", "PM"):
            return "cable"
        if s in ("F", "J", "K", "L", "M", "N", "T"):
            return "metro"
        return "owl" if "OWL" in r["route_long_name"] else "bus"
    if re.fullmatch(r"[A-Z]{1,3}\d?", s):
        return "transbay"
    if re.fullmatch(r"8\d\d", s):
        return "owl"
    return "school" if re.fullmatch(r"6\d\d", s) else "bus"


def one(feed):
    key, name, region, src, color = feed
    for attempt in range(3):
        try:
            if src.startswith("state:"):
                agency, _, prefix = src[6:].partition(":")
                return True, build_state(key, name, agency, prefix, color)
            return True, build(key, name, fetch(ac_url() if src == "ac" else src), color)
        except Exception as e:
            why = f"{type(e).__name__}: {e}"
            time.sleep(4)
    have = (OUT / f"{key}.json").exists()
    return have, f"{name}: FAILED ({why})" + (", kept the earlier copy" if have else "")


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    feeds = [f for f in FEEDS if not sys.argv[1:] or f[0] in sys.argv[1:]]
    with ProcessPoolExecutor(4) as pool:
        ok = []
        for good, line in pool.map(one, feeds):
            ok.append(good)
            print(line, flush=True)
    (OUT / "agencies.json").write_text(json.dumps([{"key": k, "name": n, "region": r} for k, n, r, *_ in FEEDS if (OUT / f"{k}.json").exists()]))
    sys.exit(0 if all(ok) else 1)
