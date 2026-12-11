-- School zones by level, and their overlap with census tracts. Run by build.py.
--
--   district pieces (elementary x middle x high) ──dissolve──▶ zones per level
--                                                  ──overlay──▶ share of each tract in each zone
LOAD spatial;

CREATE TABLE piece AS
SELECT ES_Num::INT es, MS_Num::INT ms, HS_Num::INT hs,
       ST_CollectionExtract(ST_MakeValid(ST_Transform(geom, 'EPSG:4326', 'EPSG:26916', always_xy := true)), 3) geom
FROM ST_Read('data/zones.geojson');

-- Shared borders are simplified together (15 m), so no gaps open between zones.
-- Both steps return one collection in input order; path[1] is the piece it came from.
CREATE TABLE numbered AS SELECT row_number() OVER (ORDER BY es, ms, hs) n, * FROM piece;

CREATE TABLE clean AS
SELECT part.path[1] n, ST_CollectionExtract(ST_Union_Agg(part.geom), 3) geom
FROM (SELECT unnest(ST_Dump(ST_CoverageClean(list(geom ORDER BY n)))) part FROM numbered) GROUP BY 1;

CREATE TABLE light AS
WITH thin AS (
  SELECT part.path[1] n, ST_CollectionExtract(ST_Union_Agg(part.geom), 3) geom
  FROM (SELECT unnest(ST_Dump(ST_CoverageSimplify(list(geom ORDER BY n), 15))) part FROM clean) GROUP BY 1)
SELECT es, ms, hs, thin.geom FROM thin JOIN numbered USING (n);

CREATE MACRO level_zones(t) AS TABLE
SELECT 'es' lv, es id, ST_Union_Agg(geom) geom FROM query_table(t) GROUP BY es
UNION ALL SELECT 'ms', ms, ST_Union_Agg(geom) FROM query_table(t) GROUP BY ms
UNION ALL SELECT 'hs', hs, ST_Union_Agg(geom) FROM query_table(t) GROUP BY hs;

COPY (SELECT lv, id, ST_AsGeoJSON(ST_ReducePrecision(ST_Transform(geom, 'EPSG:26916', 'EPSG:4326', always_xy := true), 0.00001)) shape,
             -- roomiest spot in the zone, for its label
             ST_AsGeoJSON(ST_Transform(ST_MaximumInscribedCircle(geom).center, 'EPSG:26916', 'EPSG:4326', always_xy := true)) mid
      FROM level_zones('light') ORDER BY lv, id) TO 'data/out_zones.json' (ARRAY true);

CREATE TABLE tract AS
SELECT FIPS fips, ST_CollectionExtract(ST_MakeValid(ST_Transform(geom, 'EPSG:4326', 'EPSG:26916', always_xy := true)), 3) geom
FROM ST_Read('data/tracts.geojson');

COPY (SELECT lv, id, fips,
             ST_Area(ST_Intersection(z.geom, t.geom)) / ST_Area(t.geom) of_tract,
             ST_Area(ST_Intersection(z.geom, t.geom)) / ST_Area(z.geom) of_zone
      FROM level_zones('piece') z JOIN tract t ON ST_Intersects(z.geom, t.geom)) TO 'data/out_overlap.json' (ARRAY true);
