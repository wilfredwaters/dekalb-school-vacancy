# DeKalb's Empty Seats

How full each DeKalb County (Georgia) public school is, by elementary, middle and high attendance zone, and how that changed from 1970 to 2026.

Static page, no build step: open `index.html` through a local server.

- `index.html`, `style.css`, `app.js`: the app. `dock.js` and `locate.js` are shared by all GIS for Equity apps; `grab.js` is the phone drag bar.
- `data.js`: made by `python3 tools/build.py` (needs the `duckdb` CLI). Don't edit.
- `python3 tools/fetch.py`: downloads the district and CDC layers into `data/`.
- `data/october_2026.csv`, `data/round4_fall_2029.csv`: typed from the district's PDFs. The build stops if they don't add up to the district's totals.

Sources and limits: the About panel in the app.
