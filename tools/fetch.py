"""Download public GIS layers into data/. Run before build.py.

Schools and zones: DeKalb County School District planning department, ArcGIS Online.
Census tracts: CDC/ATSDR Social Vulnerability Index 2022.
"""
import json
import pathlib
import urllib.parse
import urllib.request

DISTRICT = "https://services3.arcgis.com/3TzhpgpIaE4cOUGc/arcgis/rest/services"
CDC = "https://onemap.cdc.gov/onemapservices/rest/services/SVI"
DATA = pathlib.Path(__file__).resolve().parent.parent / "data"

# Staff names: not needed here, so not republished
STAFF_FIELDS = ("AreaSup",)

# file name -> (layer, filter)
LAYERS = {
    "schools": (f"{DISTRICT}/schools/FeatureServer/19", "1=1"),
    # One polygon per mix of elementary, middle and high zone, so the levels nest
    "zones": (f"{DISTRICT}/ESMSHS/FeatureServer/4", "1=1"),
    # One row per school per year since 1970, closed schools included
    "history": (f"{DISTRICT}/EnrollmentPoints/FeatureServer/0", "1=1"),
    "tracts": (f"{CDC}/CDC_ATSDR_Social_Vulnerability_Index_2022_USA/FeatureServer/2", "STCNTY='13089'"),
}


def fetch_page(path, where, offset):
    query = urllib.parse.urlencode({
        "where": where, "outFields": "*", "outSR": 4326, "f": "geojson",
        "geometryPrecision": 6, "resultOffset": offset,
    })

    with urllib.request.urlopen(f"{path}/query?{query}", timeout=90) as reply:
        return json.load(reply)


def fetch_layer(path, where):
    """All features: the server cuts long layers into pages and flags each cut."""
    layer = fetch_page(path, where, 0)
    page = layer

    while page.get("exceededTransferLimit") or page.get("properties", {}).get("exceededTransferLimit"):
        page = fetch_page(path, where, len(layer["features"]))
        layer["features"] += page["features"]

    for feature in layer["features"]:
        for field in STAFF_FIELDS:
            feature["properties"].pop(field, None)

    return layer


if __name__ == "__main__":
    DATA.mkdir(exist_ok=True)

    for name, (path, where) in LAYERS.items():
        layer = fetch_layer(path, where)
        (DATA / f"{name}.geojson").write_text(json.dumps(layer))
        print(name, len(layer["features"]))
