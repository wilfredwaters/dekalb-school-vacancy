"""Download the planner's layers into planner/data/. Run before build.py.

District planning department (ArcGIS Online): students by planning unit,
building condition, district sites. Atlanta Regional Commission: Series 17
population forecasts by census tract to 2050.
"""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / "tools"))
from fetch import DISTRICT, fetch_layer  # noqa: E402  the app's own downloader

ARC = "https://services1.arcgis.com/Ug5xGQbHsD8zuZzM/arcgis/rest/services"
DATA = pathlib.Path(__file__).resolve().parent.parent / "data"

LAYERS = {
    # Census blocks tagged with their zones: what the district draws zones from
    "blocks": (f"{DISTRICT}/CensusBlocks20_ESMSHS/FeatureServer/9", "1=1"),
    # Students living in each planning unit, by level, 2024 (the newest countywide count)
    "planning_units": (f"{DISTRICT}/Resident_Attendees_2024/FeatureServer/4", "1=1"),
    # Facility condition (FCA) and educational adequacy (ESA), 2025
    "condition": (f"{DISTRICT}/Facility_Points/FeatureServer/1", "1=1"),
    # Land the district owns, built on or vacant
    "sites": (f"{DISTRICT}/Facility_Sites/FeatureServer/0", "1=1"),
    # The superintendent's recommendation, December 2026: zones once fully in place, fall 2029
    "supt_es": (f"{DISTRICT}/Session4Locator/FeatureServer/6", "1=1"),
    "supt_ms": (f"{DISTRICT}/Session4Locator/FeatureServer/3", "1=1"),
    "supt_hs": (f"{DISTRICT}/Session4Locator/FeatureServer/0", "1=1"),
    "tracts_2050": (f"{ARC}/ARC_Forecasts_S17_2050/FeatureServer/0", "County='DeKalb'"),
}

if __name__ == "__main__":
    DATA.mkdir(exist_ok=True)
    for name, (path, where) in LAYERS.items():
        layer = fetch_layer(path, where)
        (DATA / f"{name}.geojson").write_text(json.dumps(layer))
        print(name, len(layer["features"]))
