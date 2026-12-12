"""Build plan-data.js for the planner. Usage: python3 tools/build.py (needs the duckdb CLI).

  data/blocks.geojson           census blocks with today's school by level: the planner's pieces
  data/planning_units.geojson   students living in each planning unit, by level (district, 2024)
  data/residence_2026.csv       students living in each zone, October 2026 (typed from the district's PDF)
  data/portables_2026.csv       portable classrooms per school, October 2026 (same report)
  data/tracts_2050.geojson      ARC Series 17 population forecasts by census tract
  data/condition.geojson        facility condition (FCA) and educational adequacy (ESA), 2025
  data/sites.geojson            district land, for new schools
  ../data/*                     the map app's schools, zones, enrollment and vulnerability data
"""
import collections
import csv
import json
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA, APP = ROOT / "data", ROOT.parent / "data"

LEVELS = ("es", "ms", "hs")
YEARS = (2026, 2031, 2036, 2046)      # plan milestones
ARC_YEARS = (2020, 2030, 2040, 2050)

# Totals the district prints in the October 2026 residence report
RESIDENT_ATTENDEES = {"es": 31655, "ms": 14560, "hs": 20875}
ZONED_ENROLLMENT = {"es": 35585, "ms": 15735, "hs": 23116}

# A planning unit in poverty: poverty is a top-3 structural driver of its tract, or
# its tract is as poor as DeKalb's poorest quarter (same rule as the map)
POOR_LINE = 30.3

# Vacant district land big enough for a new school, in acres. Assumed thresholds:
# Georgia guidance asks for more, and urban districts build on less.
SITE_ACRES = {"es": 8, "ms": 15, "hs": 25}

# The recommendation's school codes that are not today's: Montgomery with the
# Nancy Creek building, and John Lewis converted to Cross Keys MS
SUPT_CODES = {284277: 284, 1408: 140, 571: 9001}

# Projects already under way (Engagement Session 4, slide 4)
COMMITTED = {
    176: {"cap": 960, "year": 2027, "note": "Replacement building opens fall 2027"},     # Dresden ES
    570: {"cap": 1240, "year": 2027, "note": "Renovation adds seats, fall 2027"},         # Sequoyah MS
}
NEW_SEQUOYAH_HS = {"id": 9001, "n": "Sequoyah HS (new)", "l": "hs", "cap": 1705, "year": 2029,
                   "note": "New high school on the Sequoyah campus, fall 2029", "beside": 570}


def rows(name, folder=DATA):
    layer = json.loads((folder / f"{name}.geojson").read_text())
    return [(f["properties"], f["geometry"]) for f in layer["features"]]


def table(name, folder=DATA):
    with open(folder / name, newline="") as file:
        return list(csv.DictReader(file))


def check(label, found, expected):
    if found != expected:
        raise SystemExit(f"{label}: {found}, expected {expected}")


def interpolate(values, year):
    """Linear between ARC's decade forecasts."""
    for (y0, v0), (y1, v1) in zip(zip(ARC_YEARS, values), zip(ARC_YEARS[1:], values[1:])):
        if y0 <= year <= y1:
            return v0 + (v1 - v0) * (year - y0) / (y1 - y0)
    raise ValueError(year)


# --- Students by planning unit ---------------------------------------------

def residence():
    out = {lv: {} for lv in LEVELS}
    found = collections.Counter()
    for r in table("residence_2026.csv"):
        level = "hs" if r["name"].endswith("HS") else "ms" if r["name"].endswith("MS") else "es"
        out[level][int(r["id"])] = int(r["resident_attendees"])
        found[level] += int(r["resident_attendees"])
    for level in LEVELS:
        check(f"Resident attendees {level}", found[level], RESIDENT_ATTENDEES[level])
    return out


def units():
    if "--reuse" not in sys.argv:  # the spatial step takes a minute or two
        subprocess.run(["duckdb", "-bail"], input=(ROOT / "tools/build.sql").read_text(), text=True, cwd=ROOT, check=True)
    placed = {u["oid"]: u for u in json.loads((DATA / "out_units.json").read_text())}

    # Students per block: build.sql shares each planning unit's 2024 count among its blocks, by area
    counts = {oid: {lv: u[lv + "_raw"] for lv in LEVELS} for oid, u in placed.items()}

    # 2024 counts, rescaled so each zone matches October 2026, then raised by the
    # share of students who attend another zoned school, so totals match enrollment
    target = residence()
    raw = {lv: collections.Counter() for lv in LEVELS}
    for oid, u in placed.items():
        for level in LEVELS:
            if u[level]:
                raw[level][u[level]] += counts[oid][level]

    lift = {lv: ZONED_ENROLLMENT[lv] / RESIDENT_ATTENDEES[lv] for lv in LEVELS}
    out = []
    for oid, u in placed.items():
        if u["es"] is None:
            continue  # outside the district's zones: Decatur, Atlanta
        unit = {"id": oid, "at": [round(u["lat"], 5), round(u["lon"], 5)], "now": [u[lv] for lv in LEVELS],
                "t10": u["tract2010"], "t20": u["tract2020"], "shape": u["shape"] if isinstance(u["shape"], dict) else json.loads(u["shape"])}
        unit["d"] = [round(counts[oid][lv] * target[lv].get(u[lv], 0) / raw[lv][u[lv]] * lift[lv], 2) if raw[lv][u[lv]] else 0 for lv in LEVELS]
        out.append(unit)

    for i, level in enumerate(LEVELS):
        print(level, "students", round(sum(u["d"][i] for u in out)), "district", ZONED_ENROLLMENT[level])
    return out


def growth(out):
    """Residents in 2031, 2036, 2046 relative to 2026, from ARC's tract forecasts."""
    pops = {p["GEOID"]: [p[f"Population{y}"] for y in ARC_YEARS] for p, _ in rows("tracts_2050")}
    for u in out:
        pop = pops.get(u.pop("t10"))
        base = pop and interpolate(pop, 2026)
        u["g"] = [round(interpolate(pop, y) / base, 3) if base else 1 for y in YEARS[1:]]


def poverty(out):
    drivers = json.loads((APP / "svi_top3_structural.json").read_text())
    rate = {p["FIPS"]: p["EP_POV150"] for p, _ in rows("tracts", APP)}
    for u in out:
        t = u.pop("t20")
        u["poor"] = int(bool(t) and ("POV150" in drivers.get(t, []) or (rate.get(t) or 0) >= POOR_LINE))
        # No high school diploma is a top-3 structural driver of its tract (as on the map)
        u["dip"] = int(bool(t) and "NOHSDP" in drivers.get(t, []))


def flag_shapes(out):
    """Poverty and no-diploma areas as one shape each, for hatching: the blocks dissolved."""
    rows_ = [{"oid": u["id"], "poor": u["poor"], "dip": u["dip"], "shape": json.dumps(u["shape"])} for u in out]
    (DATA / "out_flags_in.json").write_text(json.dumps(rows_))
    sql = """
    LOAD spatial;
    CREATE TABLE b AS SELECT poor, dip, ST_MakeValid(ST_GeomFromGeoJSON(shape)) g FROM read_json('data/out_flags_in.json');
    COPY (SELECT 'pov' k, ST_AsGeoJSON(ST_ReducePrecision(ST_SimplifyPreserveTopology(ST_Union_Agg(g), 0.00005), 0.00001)) shape FROM b WHERE poor = 1
          UNION ALL
          SELECT 'dip', ST_AsGeoJSON(ST_ReducePrecision(ST_SimplifyPreserveTopology(ST_Union_Agg(g), 0.00005), 0.00001)) FROM b WHERE dip = 1)
      TO 'data/out_flags.json' (ARRAY true);
    """
    subprocess.run(["duckdb", "-bail"], input=sql, text=True, cwd=ROOT, check=True)
    shapes = json.loads((DATA / "out_flags.json").read_text())
    return {r["k"]: r["shape"] if isinstance(r["shape"], dict) else json.loads(r["shape"]) for r in shapes}


# --- Buildings and sites -----------------------------------------------------

def buildings():
    count = {int(r["id"]): r for r in table("october_2026.csv", APP)}
    cond = {p["Num"]: p for p, _ in rows("condition")}
    portables = {int(r["id"]): int(r["portables"]) for r in table("portables_2026.csv")}
    check("Portables", sum(portables.values()), 195)

    out = []
    for p, g in rows("schools", APP):
        if p["Num"] not in count:
            continue
        c, f = count[p["Num"]], cond.get(p["Num"], {})
        level = {"ES": "es", "MS": "ms", "HS": "hs"}.get(p["Type"], "es")
        b = {"id": p["Num"], "n": c["name"], "l": level, "zoned": int(p["AttArea"] == "Y"),
             "cap": int(c["capacity"]), "enr": int(c["enrollment"]), "at": [round(g["coordinates"][1], 5), round(g["coordinates"][0], 5)],
             "built": p["YearBuilt"], "fca": round(f.get("FCA") or 0.85, 3), "esa": round(f.get("ESA") or 0.8, 3), "port": portables.get(p["Num"], 0)}
        if p["Num"] in COMMITTED:
            b.update({"capNow": b["cap"]}, **COMMITTED[p["Num"]])
        out.append(b)

    beside = next(b for b in out if b["id"] == NEW_SEQUOYAH_HS["beside"])
    new = {k: v for k, v in NEW_SEQUOYAH_HS.items() if k != "beside"}
    out.append(dict(new, zoned=1, enr=0, at=beside["at"], built=new["year"], fca=1, esa=1, port=0))
    print("buildings", len(out), "zoned", sum(b["zoned"] for b in out))
    return out


def sites():
    out = []
    for p, g in rows("sites"):
        if p["Use_"] != "Vacant" or p["DCSS_Own"] != "DCSD" or (p["Acre"] or 0) < min(SITE_ACRES.values()):
            continue
        ring = g["coordinates"][0] if g["type"] == "Polygon" else g["coordinates"][0][0]
        lat, lon = sum(q[1] for q in ring) / len(ring), sum(q[0] for q in ring) / len(ring)
        out.append({"id": 8000 + len(out), "n": p["Site_Name"].replace("Fmr ", "Former "), "acres": round(p["Acre"], 1),
                    "at": [round(lat, 5), round(lon, 5)], "can": [lv for lv in LEVELS if p["Acre"] >= SITE_ACRES[lv]]})
    print("sites", len(out), [(s["n"], s["acres"], s["can"]) for s in out])
    return out


if __name__ == "__main__":
    plan_units = units()
    growth(plan_units)
    poverty(plan_units)
    edges = []
    for e in json.loads((DATA / "out_edges.json").read_text()):
        line = e["line"] if isinstance(e["line"], dict) else json.loads(e["line"])
        parts_ = line["coordinates"] if line["type"] == "MultiLineString" else [line["coordinates"]]
        edges += [[e["a"], e["b"], p] for p in parts_ if len(p) > 1]

    near = [[e["a"], e["b"]] for e in json.loads((DATA / "out_next.json").read_text())]

    # Today's zones as the map app draws them, so "today" looks the same in both modes
    app = (ROOT.parent / "data.js").read_text()
    zones = json.loads(app[app.index("var ZONES = ") + len("var ZONES = "):].split(";\n", 1)[0])
    zone_lines = {lv: [ring for z in zones[lv] for poly in (z["geometry"]["coordinates"] if z["geometry"]["type"] == "MultiPolygon" else [z["geometry"]["coordinates"]]) for ring in poly] for lv in LEVELS}
    # Superintendent's recommendation: each block's schools in fall 2029, where they differ from today
    supt = collections.defaultdict(lambda: [None, None, None])
    for row in json.loads((DATA / "out_supt.json").read_text()):
        supt[row["oid"]][LEVELS.index(row["lv"])] = SUPT_CODES.get(row["id"], row["id"])
    supt_assign = {oid: s for oid, s in supt.items()}
    print("superintendent: blocks in the recommendation", len(supt_assign))

    parts = {"YEARS": YEARS, "SUPT": supt_assign, "FLAG_SHAPES": flag_shapes(plan_units), "UNITS": plan_units, "EDGES": edges, "NEXT": near, "ZONE_LINES": zone_lines, "BUILDINGS": buildings(), "SITES": sites()}
    text = "\n".join(f"var {k} = {json.dumps(v, separators=(',', ':'))};" for k, v in parts.items())
    (ROOT / "plan-data.js").write_text("// Made by tools/build.py. Don't edit.\n" + text + "\n")
    print("plan-data.js", round(len(text) / 1e6, 1), "MB | units", len(plan_units), "| poor", sum(u["poor"] for u in plan_units))
