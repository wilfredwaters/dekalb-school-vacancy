# DeKalb's Empty Seats

How full each DeKalb County (Georgia) public school is, by elementary, middle and high attendance zone, and how that changed from 1970 to 2026.

Static page, no build step: open `index.html` through a local server.

- `index.html`, `style.css`, `app.js`: the app. `dock.js` and `locate.js` are shared by all GIS for Equity apps; `grab.js` is the phone drag bar.
- `data.js`: made by `python3 tools/build.py` (needs the `duckdb` CLI). Don't edit.
- `python3 tools/fetch.py`: downloads the district and CDC layers into `data/`.
- `data/october_2026.csv`, `data/round4_fall_2029.csv`: typed from the district's PDFs. The build stops if they don't add up to the district's totals.

Sources and limits: the About panel in the app.

## Planner (`planner/`)

Try a plan for every zone and school building, 2026 to 2046, and compare plans side by side.

- `solver.js`: the model and search (no dependencies; runs in a Web Worker and in node).
- `planner.js`, `planner.css`, `index.html`: the page. `tour.js`: the guided tour. `worker.js`: runs the solver off the main thread.
- `plan-data.js`: made by `python3 planner/tools/build.py` after `python3 planner/tools/fetch.py`.
- `node planner/tools/check.js`: reassign-only and then-build plans under low, central and high growth.
