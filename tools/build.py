"""Build data.js from data/. Usage: python3 tools/build.py (needs the duckdb CLI).

  october_2026.csv, round4_fall_2029.csv   typed from the district's PDFs, checked against their totals
  history, schools, zones, tracts .geojson downloaded by fetch.py
  svi_top3_structural.json                 top 3 structural drivers per tract, from the SVI map
"""
import collections
import csv
import json
import pathlib
import statistics
import subprocess

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"

FIRST_YEAR = 1970
COUNT_YEAR = 2026

# Totals printed in the district's own documents; a typing slip breaks the build
OCTOBER_TOTALS = {"enrollment": 81239, "capacity": 107774, "seats": 26535}
ROUND4_ENROLLMENT = {"es": 17979, "ms": 7367, "hs": 10100}

# History layer names that differ from the October 2026 report
RENAMED = {
    "Champion Theme": "Champion Theme MS",
    "DAA": "DeKalb Academy of the Arts",
    "DESA": "DeKalb Academy of the Arts",
    "DSA": "DeKalb School of the Arts",
    "E.L. Miller ES": "E. L. Miller ES",
    "Martin Luther King, Jr. HS": "Martin Luther King Jr. HS",
    "Pine Ridge ES": "Stephenson ES",
}

# A pre-K center: the district's report gives it no capacity
LEFT_OUT = {"Coralwood"}

# A tract counts for a zone when a quarter of the tract, or of the zone, overlaps
OVERLAP_MIN = 0.25

# CDC marks missing values with -999
CDC_MISSING = -999

# Adults 25+ as a share of residents, only for tracts where CDC's rounded rate is 0
ADULT_SHARE = 0.68


def read_csv(name):
    with open(DATA / name, newline="") as file:
        return list(csv.DictReader(file))


def read_rows(name):
    layer = json.loads((DATA / f"{name}.geojson").read_text())
    return [(f["properties"], (f["geometry"] or {}).get("coordinates")) for f in layer["features"]]


def check(label, found, expected):
    if found != expected:
        raise SystemExit(f"{label}: {found}, the district prints {expected}")


# --- Seats ------------------------------------------------------------

def october():
    rows = read_csv("october_2026.csv")

    for column, total in OCTOBER_TOTALS.items():
        check(f"October {column}", sum(int(r[column]) for r in rows), total)

    return {int(r["id"]): (r["name"], int(r["enrollment"]), int(r["capacity"])) for r in rows}


def round4():
    rows = read_csv("round4_fall_2029.csv")

    for level, total in ROUND4_ENROLLMENT.items():
        found = sum(int(r["enrollment"]) for r in rows if r["name"].lower().endswith(level))
        check(f"Round 4 {level}", found, total)

    return {int(r["id"]): (int(r["enrollment"]), int(r["capacity"]) if r["capacity"] else None) for r in rows}


# --- Schools ----------------------------------------------------------

def point(lonlat):
    return [round(lonlat[1], 5), round(lonlat[0], 5)]


def build_schools(now, forecast):
    """One entry per school that ever existed, with a [students, seats] pair per year."""
    schools = {}

    for row, lonlat in read_rows("history"):
        if row["Year"] is None or row["Name"] in LEFT_OUT:
            continue

        name = RENAMED.get(row["Name"], row["Name"])
        school = schools.setdefault(name, {"n": name, "years": {}, "last": 0})
        school["years"][row["Year"]] = [row["Enr"], row["Capacity"]]

        # The latest record wins: schools move and change type
        if row["Year"] > school["last"]:
            school.update(last=row["Year"], l=row["Type"].lower(), at=point(lonlat))

    zoned = {row["Num"]: (row["AttArea"] == "Y", lonlat) for row, lonlat in read_rows("schools")}

    for number, (name, students, seats) in now.items():
        if name not in schools:
            raise SystemExit(f"{name}: no history, add it to RENAMED")

        has_zone, lonlat = zoned[number]
        school = schools[name]
        school.update(id=number, z=int(has_zone), at=point(lonlat))
        school["years"][COUNT_YEAR] = [students, seats]

        if number in forecast:
            school["f"] = forecast[number]

    out = []
    for school in sorted(schools.values(), key=lambda s: s["n"]):
        years = school.pop("years")
        school.pop("last")
        school["y"] = min(years)
        school["s"] = [years.get(y) or 0 for y in range(min(years), max(years) + 1)]
        out.append(school)

    return out


def build_charters():
    spots = {row["Name"]: lonlat for row, lonlat in read_rows("schools")}
    return [{"n": r["name"], "e": int(r["enrollment"]), "at": point(spots[r["gis_name"]])}
            for r in read_csv("charters_2026.csv")]


# --- Zones and census tracts ------------------------------------------

def people(tract, measure, fallback):
    """(people affected, people counted) for a CDC measure."""
    affected, rate = tract[f"E_{measure}"], tract[f"EP_{measure}"]

    if CDC_MISSING in (affected, rate):
        return 0, 0

    return affected, affected / rate * 100 if rate > 0 else fallback


def build_zones():
    subprocess.run(["duckdb", "-bail"], input=(ROOT / "tools/build.sql").read_text(), text=True, cwd=ROOT, check=True)
    overlaps = json.loads((DATA / "out_overlap.json").read_text())
    shapes = json.loads((DATA / "out_zones.json").read_text())

    drivers = json.loads((DATA / "svi_top3_structural.json").read_text())
    tracts = {row["FIPS"]: row for row, _ in read_rows("tracts")}

    # "A major issue": as poor as the poorest quarter of the county's tracts
    rates = [tracts[fips]["EP_POV150"] for fips in drivers]
    poor_line = round(statistics.quantiles(rates, n=4)[2], 1)

    by_zone = collections.defaultdict(list)
    for row in overlaps:
        by_zone[row["lv"], row["id"]].append(row)

    zones = {"es": [], "ms": [], "hs": []}
    for shape in shapes:
        sums = collections.Counter()
        found = {"NOHSDP": [], "POV150": []}

        for row in by_zone[shape["lv"], shape["id"]]:
            tract = tracts[row["fips"]]
            poor, counted = people(tract, "POV150", tract["E_TOTPOP"])
            no_diploma, adults = people(tract, "NOHSDP", tract["E_TOTPOP"] * ADULT_SHARE)
            sums.update({"poor": poor * row["of_tract"], "counted": counted * row["of_tract"],
                         "no_diploma": no_diploma * row["of_tract"], "adults": adults * row["of_tract"]})

            if max(row["of_tract"], row["of_zone"]) < OVERLAP_MIN:
                continue

            for measure, names in found.items():
                if measure in drivers.get(row["fips"], []):
                    names.append(row["fips"][5:].lstrip("0")[:-2] + "." + row["fips"][-2:])

        poverty = round(100 * sums["poor"] / sums["counted"], 1)
        zones[shape["lv"]].append({
            "type": "Feature", "geometry": shape["shape"],
            "properties": {"id": shape["id"], "mid": point(shape["mid"]["coordinates"]),
                           "dt": sorted(found["NOHSDP"]), "pt": sorted(found["POV150"]),
                           "pr": poverty, "dr": round(100 * sums["no_diploma"] / sums["adults"], 1),
                           "poor": int(poverty >= poor_line)},
        })

    return zones, poor_line


if __name__ == "__main__":
    now, forecast = october(), round4()
    schools = build_schools(now, forecast)
    zones, poor_line = build_zones()

    zone_ids = {z["properties"]["id"] for level in zones.values() for z in level}
    check("Zones without a school", zone_ids - {s.get("id") for s in schools if s.get("z")}, set())
    check("Schools without their zone", {s["id"] for s in schools if s.get("z")} - zone_ids, set())

    parts = {"FIRST_YEAR": FIRST_YEAR, "COUNT_YEAR": COUNT_YEAR, "POOR_LINE": poor_line,
             "SCHOOLS": schools, "CHARTERS": build_charters(), "ZONES": zones}
    lines = [f"var {name} = {json.dumps(value, separators=(',', ':'))};" for name, value in parts.items()]
    (ROOT / "data.js").write_text("// Made by tools/build.py. Don't edit.\n" + "\n".join(lines) + "\n")

    print("schools ever", len(schools), "| poverty line", poor_line)
    for level, items in zones.items():
        flags = [z["properties"] for z in items]
        print(level, len(items), "diploma", sum(bool(f["dt"]) for f in flags), "poverty driver", sum(bool(f["pt"]) for f in flags),
              "poor zone", sum(f["poor"] for f in flags), "either", sum(bool(f["pt"]) or bool(f["poor"]) for f in flags))
