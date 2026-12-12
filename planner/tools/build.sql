-- The planner's pieces: census blocks, the district's own building blocks for
-- zones. They tile the district with no gaps and follow streets and streams, so
-- plan zones draw like the district's maps. Run by build.py from the planner folder.
--
--   census blocks (with today's school by level) ──┐
--   planning units (students by level, 2024) ──────┴──► students per block, by area
LOAD spatial;

CREATE MACRO utm(g) AS ST_CollectionExtract(ST_MakeValid(ST_Transform(g, 'EPSG:4326', 'EPSG:26916', always_xy := true)), 3);
CREATE MACRO wgs(g) AS ST_Transform(g, 'EPSG:26916', 'EPSG:4326', always_xy := true);

CREATE TABLE block AS
SELECT row_number() OVER (ORDER BY OBJECTID) n, OBJECTID oid, GEOID geoid,
       ES_Num::INT es, MS_Num::INT ms, HS_Num::INT hs, utm(geom) geom
FROM ST_Read('data/blocks.geojson') WHERE NOT ST_IsEmpty(utm(geom));

-- Students: each planning unit's count shared among the blocks it overlaps, by area
CREATE TABLE pu AS
SELECT OBJECTID pid, COALESCE(F0_5, 0) + COALESCE(P3_PK, 0) es, COALESCE(F6_8, 0) ms, COALESCE(F9_12, 0) hs, utm(geom) geom
FROM ST_Read('data/planning_units.geojson') WHERE NOT ST_IsEmpty(utm(geom));

CREATE TABLE share AS
SELECT b.oid, p.pid, ST_Area(ST_Intersection(b.geom, p.geom)) / ST_Area(p.geom) s
FROM block b JOIN pu p ON ST_Intersects(b.geom, p.geom);

CREATE TABLE students AS
SELECT s.oid, SUM(s.s * p.es) es, SUM(s.s * p.ms) ms, SUM(s.s * p.hs) hs
FROM share s JOIN pu p USING (pid) GROUP BY s.oid;

-- Simplified together (8 m), so neighbors keep one shared edge. Each step
-- returns one collection in input order; path[1] is the block it came from.
CREATE MACRO parts(c) AS TABLE
SELECT part.path[1] n, ST_CollectionExtract(ST_Union_Agg(part.geom), 3) geom
FROM (SELECT unnest(ST_Dump(c)) part) GROUP BY 1;

CREATE TABLE clean AS SELECT * FROM parts((SELECT ST_CoverageClean(list(geom ORDER BY n)) FROM block));
-- A tiny block can simplify away: it keeps its unsimplified shape
CREATE TABLE light AS
SELECT block.oid, CASE WHEN thin.geom IS NULL OR ST_IsEmpty(thin.geom) THEN clean.geom ELSE thin.geom END geom
FROM block JOIN clean USING (n)
LEFT JOIN parts((SELECT ST_CoverageSimplify(list(geom ORDER BY n), 8) FROM clean)) thin USING (n);

CREATE TABLE inside AS SELECT oid, ST_PointOnSurface(geom) pt FROM block;
CREATE TABLE t2010 AS SELECT GEOID g, utm(geom) geom FROM ST_Read('data/tracts_2050.geojson');

-- A block's 2020 census tract is the first 11 digits of its id; ARC's forecast
-- tracts are 2010's, found by location
COPY (
  SELECT b.oid, ST_Y(wgs(i.pt)) lat, ST_X(wgs(i.pt)) lon, b.es, b.ms, b.hs, a.g tract2010, left(b.geoid, 11) tract2020,
         COALESCE(s.es, 0) es_raw, COALESCE(s.ms, 0) ms_raw, COALESCE(s.hs, 0) hs_raw,
         ST_AsGeoJSON(ST_ReducePrecision(wgs(l.geom), 0.00001)) shape
  FROM block b JOIN inside i USING (oid) JOIN light l USING (oid)
  LEFT JOIN students s USING (oid)
  LEFT JOIN t2010 a ON ST_Contains(a.geom, i.pt)
  ORDER BY b.oid) TO 'data/out_units.json' (ARRAY true);

-- Shared edges, drawn only where a plan puts the two sides in different schools
COPY (
  SELECT a.oid a, b.oid b, ST_AsGeoJSON(ST_ReducePrecision(wgs(ST_LineMerge(ST_CollectionExtract(ST_Intersection(a.geom, b.geom), 2))), 0.00001)) line
  FROM light a JOIN light b ON a.oid < b.oid AND ST_Intersects(a.geom, b.geom)
  WHERE NOT ST_IsEmpty(ST_CollectionExtract(ST_Intersection(a.geom, b.geom), 2))) TO 'data/out_edges.json' (ARRAY true);

-- Neighbors, for keeping zones in one piece: blocks that share an edge
COPY (
  SELECT a.oid a, b.oid b FROM light a JOIN light b ON a.oid < b.oid AND ST_Intersects(a.geom, b.geom)
  WHERE NOT ST_IsEmpty(ST_CollectionExtract(ST_Intersection(a.geom, b.geom), 2))) TO 'data/out_next.json' (ARRAY true);

-- The superintendent's recommended zones for fall 2029, by block (blocks outside
-- the six Phase 1 clusters keep today's zones)
CREATE TABLE supt AS
SELECT 'es' lv, SCHOOL_ID::BIGINT id, utm(geom) geom FROM ST_Read('data/supt_es.geojson')
UNION ALL SELECT 'ms', SCHOOL_ID::BIGINT, utm(geom) FROM ST_Read('data/supt_ms.geojson')
UNION ALL SELECT 'hs', SCHOOL_ID::BIGINT, utm(geom) FROM ST_Read('data/supt_hs.geojson');
COPY (SELECT i.oid, s.lv, s.id FROM inside i JOIN supt s ON ST_Contains(s.geom, i.pt)) TO 'data/out_supt.json' (ARRAY true);
