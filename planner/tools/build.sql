-- Planning units: map shapes, shared edges, and which zone and census tracts each one falls in.
-- Run by build.py from the planner folder.
LOAD spatial;

CREATE MACRO utm(g) AS ST_CollectionExtract(ST_MakeValid(ST_Transform(g, 'EPSG:4326', 'EPSG:26916', always_xy := true)), 3);
CREATE MACRO wgs(g) AS ST_Transform(g, 'EPSG:26916', 'EPSG:4326', always_xy := true);

CREATE TABLE pu AS
SELECT row_number() OVER (ORDER BY OBJECTID) n, OBJECTID oid, utm(geom) geom
FROM ST_Read('data/planning_units.geojson') WHERE NOT ST_IsEmpty(utm(geom));

-- Fill the gaps between units (roads, creeks, parks, land with no homes), so the
-- units tile the district like zones do. Each gap goes to the nearest unit:
-- points every 60 m along every unit's edge, a Voronoi cell around each point,
-- cells joined by unit, cut to the district.
--
--   unit A  ░ gap ░  unit B        unit A ▓▓▓|▓▓▓ unit B
--                          ──►            (split halfway)
CREATE TABLE district AS SELECT ST_Union_Agg(utm(geom)) geom FROM ST_Read('../data/zones.geojson');
CREATE TABLE rings AS SELECT oid, unnest(ST_Dump(ST_Boundary(geom))).geom line FROM pu;
CREATE TABLE edge_pts AS
SELECT oid, unnest(ST_Dump(ST_Points(line))).geom pt FROM rings
UNION ALL
SELECT oid, unnest(ST_Dump(ST_LineInterpolatePoints(line, LEAST(1.0, 60 / ST_Length(line)), true))).geom FROM rings WHERE ST_Length(line) > 60;
CREATE TABLE cells AS SELECT unnest(ST_Dump(ST_VoronoiDiagram(ST_Collect(list(pt))))).geom cell FROM edge_pts;
CREATE TABLE owned AS SELECT e.oid, c.cell FROM cells c JOIN edge_pts e ON ST_Contains(c.cell, e.pt);
CREATE TABLE tiled AS
SELECT pu.n, pu.oid, ST_CollectionExtract(ST_MakeValid(ST_Union(ST_Intersection(ST_Union_Agg(o.cell), (SELECT geom FROM district)), any_value(pu.geom))), 3) geom
FROM owned o JOIN pu USING (oid) GROUP BY pu.n, pu.oid;

-- Simplified together (35 m), so neighbors keep one shared edge and the file stays small. Each step
-- returns one collection in input order; path[1] is the unit it came from.
CREATE MACRO parts(c) AS TABLE
SELECT part.path[1] n, ST_CollectionExtract(ST_Union_Agg(part.geom), 3) geom
FROM (SELECT unnest(ST_Dump(c)) part) GROUP BY 1;

CREATE TABLE clean AS SELECT * FROM parts((SELECT ST_CoverageClean(list(geom ORDER BY n)) FROM tiled));
CREATE TABLE light AS
SELECT pu.oid, thin.geom FROM parts((SELECT ST_CoverageSimplify(list(geom ORDER BY n), 35) FROM clean)) thin JOIN pu USING (n);

CREATE TABLE inside AS SELECT oid, ST_PointOnSurface(geom) pt FROM pu;

CREATE TABLE zone AS SELECT ES_Num::INT es, MS_Num::INT ms, HS_Num::INT hs, utm(geom) geom FROM ST_Read('../data/zones.geojson');
CREATE TABLE t2010 AS SELECT GEOID g, utm(geom) geom FROM ST_Read('data/tracts_2050.geojson');
CREATE TABLE t2020 AS SELECT FIPS g, utm(geom) geom FROM ST_Read('../data/tracts.geojson');

COPY (
  SELECT i.oid, ST_Y(wgs(i.pt)) lat, ST_X(wgs(i.pt)) lon, z.es, z.ms, z.hs, a.g tract2010, b.g tract2020,
         ST_AsGeoJSON(ST_ReducePrecision(wgs(l.geom), 0.00001)) shape
  FROM inside i JOIN light l USING (oid)
  LEFT JOIN zone z ON ST_Contains(z.geom, i.pt)
  LEFT JOIN t2010 a ON ST_Contains(a.geom, i.pt)
  LEFT JOIN t2020 b ON ST_Contains(b.geom, i.pt)
  ORDER BY i.oid) TO 'data/out_units.json' (ARRAY true);

-- Shared edges, drawn only where a plan puts the two sides in different schools
COPY (
  SELECT a.oid a, b.oid b, ST_AsGeoJSON(ST_ReducePrecision(wgs(ST_LineMerge(ST_CollectionExtract(ST_Intersection(a.geom, b.geom), 2))), 0.00001)) line
  FROM light a JOIN light b ON a.oid < b.oid AND ST_Intersects(a.geom, b.geom)
  WHERE NOT ST_IsEmpty(ST_CollectionExtract(ST_Intersection(a.geom, b.geom), 2))) TO 'data/out_edges.json' (ARRAY true);

-- Neighbors, for keeping zones in one piece: units that touch, now the gaps are filled
COPY (SELECT a.oid a, b.oid b FROM light a JOIN light b ON a.oid < b.oid AND ST_DWithin(a.geom, b.geom, 2)) TO 'data/out_next.json' (ARRAY true);
