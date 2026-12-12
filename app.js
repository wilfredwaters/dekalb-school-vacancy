// How full DeKalb County's public schools are. Data: data.js (tools/build.py).
//
//   timeline  1970 ─────────── 2025 │ 2026 count │ 2029 forecast
//   map       circles at schools    │ zones filled by their school
//
// Zones are today's, so past years never fill them.
(function(){
var FORECAST_YEAR = 2029, FORECAST_STOP = COUNT_YEAR + 1; // last stop on the slider
var PLAY_MS = 480, HOLD_MS = 1500;       // a year; the 2026 count before the forecast
var RAMP = [[.4, '#ffe234'], [.9, '#4fae5a'], [1, '#4fae5a'], [1.0001, '#f0987a'], [1.4, '#b5121b']]; // share filled, color
var OVER_ABOVE = 1, UNDER_BELOW = 0.8;   // legend categories
var DOT_SCALE = 0.36, ZONED_DOT = 2.5;   // circle radius = sqrt(seats) * DOT_SCALE
var NAME_ZOOM = {es:12.5, ms:11, hs:11}; // school names join the numbers from here
var COL = {over:'#b5121b', empty:'#ffe234', pov:'#2446c8'};
var PHONE_W = 700;                       // phone layout, as in style.css
var BOLD_ZOOM = 12;                      // thinner outlines before this zoom
var LABEL_H = 14, LABEL_CH = 7.2;        // a number's height and width per letter, px
var LEVEL = {es:'elementary', ms:'middle', hs:'high', all:'all'};
var ONE = {es:'Elementary school', ms:'Middle school', hs:'High school'};
var PAIR = {students:0, seats:1};
var URL_ROUND4 = 'https://www.dekalbschoolsga.org/divisions/access-and-opportunity/sap/engagement-session-4';
var URL_COUNT = 'https://www.dekalbschoolsga.org/fs/resource-manager/view/d3e27430-bf92-4c8a-8127-b7cc13dc7260';
var URL_HISTORY = 'https://services3.arcgis.com/3TzhpgpIaE4cOUGc/arcgis/rest/services/EnrollmentPoints/FeatureServer';

function $(id){ return document.getElementById(id); }
function esc(s){ return String(s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;'}[c]; }); }
function fmt(n){ return Math.round(n).toLocaleString('en-US'); }
function pct(x){ return Math.round(x * 100) + '%'; }
function link(url, text){ return '<a href="' + url + '" target="_blank" rel="noopener">' + text + '</a>'; }

// --- Color: red, green, yellow, mixed in OKLab so steps look even ------

function toLab(hex){
  var c = [1, 3, 5].map(function(i){
    var v = parseInt(hex.substr(i, 2), 16) / 255;
    return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4);
  });
  var l = Math.cbrt(.4122214708 * c[0] + .5363325363 * c[1] + .0514459929 * c[2]);
  var m = Math.cbrt(.2119034982 * c[0] + .6806995451 * c[1] + .1073969566 * c[2]);
  var s = Math.cbrt(.0883024619 * c[0] + .2817188376 * c[1] + .6299787005 * c[2]);
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s];
}
function toRgb(lab){
  var l = Math.pow(lab[0] + .3963377774 * lab[1] + .2158037573 * lab[2], 3);
  var m = Math.pow(lab[0] - .1055613458 * lab[1] - .0638541728 * lab[2], 3);
  var s = Math.pow(lab[0] - .0894841775 * lab[1] - 1.291485548 * lab[2], 3);
  return 'rgb(' + [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s].map(function(v){
    v = Math.max(0, Math.min(1, v));
    return Math.round(255 * (v <= .0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - .055));
  }).join() + ')';
}
// The ramp breaks at 100%: one student over is already a pale red, never a brown
var LABS = RAMP.map(function(s){ return {at:s[0], lab:toLab(s[1])}; });
function color(filled){
  var x = Math.max(LABS[0].at, Math.min(LABS[LABS.length - 1].at, filled)), i = 1;
  while (LABS[i].at < x){ i++; }
  var a = LABS[i - 1], b = LABS[i], t = (x - a.at) / (b.at - a.at);
  return toRgb(a.lab.map(function(v, k){ return v + (b.lab[k] - v) * t; }));
}

// --- Seats at a stop on the timeline ------------------------------------

var byId = {};
SCHOOLS.forEach(function(s){ if (s.id){ byId[s.id] = s; } });

// What a school shows at a stop, or null if it wasn't open:
// {students, seats, filled, empty, old: October count standing in for a forecast}
function seatsAt(s, stop){
  var pair = s.s[Math.min(stop, COUNT_YEAR) - s.y], old = false;
  if (!pair){ return null; }

  if (stop === FORECAST_STOP){
    old = !s.f;
    // Round 4 prints no capacity for a school due to close: today's is used
    if (s.f){ pair = [s.f[PAIR.students], s.f[PAIR.seats] || pair[PAIR.seats]]; }
  }

  var students = pair[PAIR.students], seats = pair[PAIR.seats];
  return {students:students, seats:seats, filled:students / seats, empty:seats - students, old:old};
}
function category(filled){ return filled > OVER_ABOVE ? 'over' : filled < UNDER_BELOW ? 'under' : 'near'; }
function inLevel(s){ return state.level === 'all' || s.l === state.level; }

function totals(stop, test){
  var t = {students:0, seats:0, schools:0, empty:0, over:0};
  SCHOOLS.forEach(function(s){
    var v = inLevel(s) && seatsAt(s, stop);
    if (!v || test && !test(v)){ return; }
    t.students += v.students; t.seats += v.seats; t.schools++;
    t[v.empty >= 0 ? 'empty' : 'over'] += Math.abs(v.empty);
  });
  return t;
}

// --- Map ------------------------------------------------------------------

var BOTTOM = '190px';
dock.panel({id:'title', side:'left', width:370, bottom:BOTTOM});
dock.panel({id:'info', side:'right', width:300, bottom:BOTTOM});
var ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
var OSM = '&copy; OpenStreetMap contributors', CREDIT = ' | Data: DeKalb County School District, CDC/ATSDR';
var map = L.map('map', {zoomSnap:.25, maxZoom:17});
var gray = L.tileLayer(ESRI + 'Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {maxNativeZoom:16, maxZoom:17, attribution:'Esri, HERE, Garmin, ' + OSM + CREDIT}).addTo(map);
L.control.layers({
  'Light gray': gray,
  'Streets': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:17, attribution:OSM + CREDIT}),
  'Satellite': L.tileLayer(ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false', {maxZoom:17, attribution:'Esri, Maxar, Earthstar Geographics' + CREDIT})
}, null, {position:'topright'}).addTo(map);

var pen = L.svg({padding:.5});
// Schools get their own pane, so redrawn zones never cover them
map.createPane('schools').style.zIndex = 450;
var dotPen = L.svg({padding:.5, pane:'schools'});
map.createPane('picked').style.zIndex = 455;
map.getPane('picked').style.pointerEvents = 'none';
var county = L.geoJSON({type:'FeatureCollection', features:ZONES.hs}).getBounds();
map.fitBounds(county, {padding:[8, 8]});
locateMe(map, {zoom:function(){ return 14; }, area:[[33.6, -84.36], [33.98, -84.0]], place:'DeKalb County'});

// An outline that stays inside its own zone, so neighbors' lines never mix:
// a double-width stroke, clipped to the zone.
var clips = 0;
var Inset = L.Polygon.extend({
  onAdd:function(m){
    this._clip = document.createElementNS('http://www.w3.org/2000/svg', 'clipPath');
    this._clip.id = 'inset' + (++clips);
    this._clip.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
    L.Polygon.prototype.onAdd.call(this, m);
    this._path.parentNode.appendChild(this._clip);
    this._path.setAttribute('clip-path', 'url(#' + this._clip.id + ')');
  },
  onRemove:function(m){ this._clip.remove(); L.Polygon.prototype.onRemove.call(this, m); },
  _updatePath:function(){
    L.Polygon.prototype._updatePath.call(this);
    this._clip.firstChild.setAttribute('d', this._path.getAttribute('d') || 'M0 0');
  }
});
function inset(feature, style){
  var g = feature.geometry;
  var rings = L.GeoJSON.coordsToLatLngs(g.coordinates, g.type === 'Polygon' ? 1 : 2);
  return new Inset(rings, Object.assign({renderer:pen, fill:false, interactive:false, noClip:true, smoothFactor:0, opacity:1, lineCap:'butt'}, style));
}

var state = {level:'es', stop:COUNT_YEAR, sort:'empty'};
var on = {zones:true, nums:true, dip:true, pov:true, free:true, cha:false, over:true, near:true, under:true, driver:true, poor:true};
var groups = {zones:L.layerGroup().addTo(map), marks:L.layerGroup().addTo(map), dots:L.layerGroup().addTo(map), nums:L.layerGroup().addTo(map), cha:L.layerGroup(), picked:L.layerGroup().addTo(map)};

function zonesFilled(){ return state.stop >= COUNT_YEAR && state.level !== 'all'; }
function isPoor(p){ return on.pov && (on.driver && p.pt.length || on.poor && p.poor); }

// Zones: filled now, thin lines in the past. The "All" view has no zones.
function drawZones(){
  groups.zones.clearLayers(); groups.marks.clearLayers(); groups.nums.clearLayers();
  if (state.level === 'all'){ return; }
  var crowded = zonesFilled() ? crowdedZones() : {};

  ZONES[state.level].forEach(function(z){
    var p = z.properties, s = byId[p.id], v = seatsAt(s, state.stop);
    var fill = zonesFilled() && on.zones && on[category(v.filled)];
    var past = !zonesFilled();
    var shape = L.geoJSON(z, {renderer:pen, interactive:fill, smoothFactor:.5,
      style:{color:past ? '#888' : '#333', weight:past ? .7 : 1, fill:fill, fillColor:fill ? color(v.filled) : '', fillOpacity:.72}}).addTo(groups.zones);
    if (past){ return; }

    if (fill){
      onPoint(shape, s);
    }

    // From the zone's edge inward: dashes, then the blue band
    var dash = on.dip && p.dt.length;
    var bold = map.getZoom() >= BOLD_ZOOM;
    if (isPoor(p)){ inset(z, {color:COL.pov, weight:(dash ? 9 : 5) + (bold ? 4 : 0)}).addTo(groups.marks); }
    if (dash){
      inset(z, {color:'#fff', weight:bold ? 7 : 5}).addTo(groups.marks);
      inset(z, {color:'#000', weight:bold ? 6 : 4, dashArray:bold ? '8 6' : '5 4'}).addTo(groups.marks);
    }

    if (fill && on.nums && !crowded[p.id]){
      L.marker(p.mid, {interactive:false, keyboard:false, icon:L.divIcon({className:'num', iconSize:[0, 0],
        html:'<div><small>' + esc(s.n.replace(/ (ES|MS|HS)$/, '')) + '</small>' + seatText(v) + (v.old ? '&dagger;' : '') + '</div>'})}).addTo(groups.nums);
    }
  });
}
// Zones whose number would land on another; the larger number stays
function crowdedZones(){
  var kept = [], out = {}, names = map.getZoom() >= NAME_ZOOM[state.level];
  ZONES[state.level].map(function(z){
    var s = byId[z.properties.id], v = seatsAt(s, state.stop);
    return {id:s.id, at:map.project(z.properties.mid), size:Math.abs(v.empty),
      w:Math.max(seatText(v).length + 1, names ? s.n.length - 3 : 0) * LABEL_CH, h:LABEL_H * (names ? 2 : 1)};
  }).sort(function(a, b){ return b.size - a.size; }).forEach(function(l){
    var hit = kept.some(function(k){ return Math.abs(k.at.x - l.at.x) < (k.w + l.w) / 2 && Math.abs(k.at.y - l.at.y) < (k.h + l.h) / 2; });
    if (hit){ out[l.id] = true; } else { kept.push(l); }
  });
  return out;
}
function seatText(v){ return v.empty < 0 ? fmt(-v.empty) + ' over' : fmt(v.empty); }

// Schools: one lasting circle each, so color and size glide between years
var dots = SCHOOLS.map(function(s){
  var dot = L.circleMarker(s.at, {renderer:dotPen, pane:'schools', className:'sch', color:'#222', weight:1.2, fillOpacity:.85});
  onPoint(dot, s);
  return dot;
});
function zoneOf(s){
  var z = s.z && ZONES[s.l].filter(function(f){ return f.properties.id === s.id; })[0];
  return z ? z.properties : null;
}
function drawDots(){
  SCHOOLS.forEach(function(s, i){
    var dot = dots[i], v = inLevel(s) && seatsAt(s, state.stop);
    var plain = v && s.z && zonesFilled(); // its zone already carries the color
    var show = v && (plain || on[category(v.filled)] && (zonesFilled() ? on.free : on.zones));
    if (!show){ groups.dots.removeLayer(dot); return; }

    dot.setStyle({fillColor:plain ? '#222' : color(v.filled), weight:plain ? 1 : 1.2, color:plain ? '#fff' : '#222'});
    dot.setRadius(plain ? ZONED_DOT : Math.sqrt(v.seats) * DOT_SCALE * (zonesFilled() ? .75 : 1));
    groups.dots.addLayer(dot);
  });
}

CHARTERS.forEach(function(c){
  onPoint(L.circleMarker(c.at, {renderer:dotPen, pane:'schools', radius:6, color:'#666', weight:2, fillColor:'#fff', fillOpacity:.8}).addTo(groups.cha), c);
});

function nameLabels(){ map.getContainer().classList.toggle('named', map.getZoom() >= (NAME_ZOOM[state.level] || 99)); }
map.on('zoomend', function(){ nameLabels(); if (zonesFilled()){ drawZones(); } });

// --- Details panel ------------------------------------------------------------

function vacancy(v){ return v.empty < 0 ? pct(v.filled - 1) + ' over capacity' : pct(1 - v.filled) + ' vacant'; }
function stopName(v){
  if (state.stop < COUNT_YEAR){ return String(state.stop); }
  return state.stop === COUNT_YEAR || v.old ? 'October 2026 count' : 'Fall 2029 forecast, current boundaries';
}

function charterText(c){
  return '<h2>' + esc(c.n) + '</h2><span class="lbl">Charter school</span><div>' + fmt(c.e) + ' students in October 2026. The district publishes no capacity, so there is no vacancy rate.</div><div class="lbl">Source: ' + link(URL_COUNT, 'October 2026 report') + '</div>';
}
function schoolText(s, zone){
  var v = seatsAt(s, state.stop);
  if (!v){
    return '<h2>' + esc(s.n) + '</h2><span class="lbl">' + ONE[s.l] + '</span><div>' +
      (state.stop < s.y ? 'Not open yet in ' + state.stop + '. The record starts in ' + s.y : 'No longer open under this name in ' + stopYear() + '. The record ends in ' + (s.y + s.s.length - 1)) + '.</div>' + spark(s);
  }

  var forecast = state.stop === FORECAST_STOP && s.f;
  var html = '<h2>' + esc(s.n) + '</h2><span class="lbl">' + ONE[s.l] + (s.id && !s.z ? ', no attendance zone' : '') + ' &middot; ' + stopName(v) + '</span>' +
    '<div class="big">' + vacancy(v) + '</div>' +
    '<div>' + fmt(v.students) + ' students, ' + fmt(v.seats) + ' seats: ' + (v.empty < 0 ? fmt(-v.empty) + ' students over' : fmt(v.empty) + ' empty') + '.</div>';

  if (forecast){
    var now = seatsAt(s, COUNT_YEAR);
    html += '<div>October 2026: ' + fmt(now.students) + ' students, ' + fmt(now.seats) + ' seats, ' + vacancy(now) + '.</div>';
  }
  if (state.stop === FORECAST_STOP && v.old){ html += '<div class="lbl">&dagger; Round 4 has no figure for this school.</div>'; }

  html += spark(s);

  if (zone && state.stop >= COUNT_YEAR){
    html += '<div>In this zone, about ' + Math.round(zone.pr) + '% of residents live below 150% of the poverty line and ' + Math.round(zone.dr) + '% of adults have no high school diploma.</div>';
    if (zone.dt.length){ html += '<div><b>No diploma</b> is a top-3 structural driver in ' + tractList(zone.dt) + '.</div>'; }
    if (zone.pt.length){ html += '<div><b>Poverty</b> is a top-3 structural driver in ' + tractList(zone.pt) + '.</div>'; }
  }

  return html + '<div class="lbl">Sources: ' + (forecast ? link(URL_ROUND4, 'Round 4, Dec 2026') + ', ' : '') +
    link(URL_COUNT, 'October 2026 report') + ', ' + link(URL_HISTORY, 'history 1970&ndash;2025') + (zone ? ', CDC SVI 2022' : '') + '</div>';
}
function tractList(names){ return 'census tract' + (names.length > 1 ? 's ' : ' ') + names.join(', '); }

function stopYear(){ return state.stop === FORECAST_STOP ? FORECAST_YEAR : state.stop; }

// The panel keeps its school while the years play. Minimizing it turns
// identifying off: hovering then shows the name and nothing else.
var picked = null, infoTab = document.querySelectorAll('.dock-tab')[1];
function identifying(){ return !document.body.classList.contains('no-right'); }
// Pointing at a shape fills the panel; the map itself shows only the name.
// Touch screens have no hover, so there a tap does it.
function onPoint(layer, x){
  layer.bindTooltip(esc(x.n), {sticky:true});
  layer.on('mouseover', function(){ if (identifying() && x !== picked){ pick(x); } });
  layer.on('click', function(){
    if (!identifying()){ return; }
    pick(x);
    if (window.innerWidth <= PHONE_W){ $('info').scrollIntoView({block:'start'}); }
  });
}
function pick(x){ picked = x; showInfo(); }
function showInfo(){
  var x = picked;
  $('detail').innerHTML = !x ? '<span class="lbl">' + (L.Browser.mobile ? 'Tap' : 'Point at') + ' a zone or school for its details. Minimize this panel to stop identifying.</span>' : x.s ? schoolText(x, zoneOf(x)) : charterText(x);

  // Show on the map what the panel describes
  groups.picked.clearLayers();
  if (!x || !identifying() || x.s && !seatsAt(x, state.stop)){ return; }
  if (x.s && x.z && zonesFilled() && x.l === state.level){
    var zone = ZONES[x.l].filter(function(f){ return f.properties.id === x.id; })[0];
    [['#fff', 7], ['#111', 4]].forEach(function(k){ L.geoJson(zone, {pane:'picked', interactive:false, smoothFactor:.5, style:{color:k[0], weight:k[1], fill:false, opacity:1}}).addTo(groups.picked); });
    return;
  }
  var r = x.s ? Math.sqrt(seatsAt(x, state.stop).seats) * DOT_SCALE : 6;
  [['#fff', 7], ['#111', 4]].forEach(function(k){ L.circleMarker(x.at, {pane:'picked', interactive:false, radius:r + 5, color:k[0], weight:k[1], fill:false}).addTo(groups.picked); });
}
function infoToggled(){
  $('infoBtn').textContent = identifying() ? 'Hide' : 'Show';
  showInfo();
}
new MutationObserver(infoToggled).observe(document.body, {attributes:true, attributeFilter:['class']});
$('infoBtn').addEventListener('click', function(){ infoTab.click(); });

// Small chart in the panel: students against seats, as long as the school ran
function spark(s){
  var W = 270, H = 64, PAD = 13, n = s.s.length;
  if (n < 2){ return ''; }
  var top = Math.max.apply(null, s.s.map(function(p){ return p ? Math.max(p[0], p[1]) : 0; }));
  function line(k){
    return s.s.map(function(p, i){ return p ? (i && s.s[i - 1] ? 'L' : 'M') + (i / (n - 1) * W).toFixed(1) + ' ' + (PAD + (1 - p[k] / top) * (H - 2 * PAD)).toFixed(1) : ''; }).join('');
  }
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Students and seats over time"><path d="' + line(PAIR.seats) + '" fill="none" stroke="#888" stroke-width="2" stroke-dasharray="4 3"/><path d="' + line(PAIR.students) + '" fill="none" stroke="currentColor" stroke-width="2"/>' +
    '<text x="0" y="9" font-size="10" fill="currentColor" opacity=".7">students (solid), seats (dashed)</text><text x="0" y="' + (H - 1) + '" font-size="10" fill="currentColor" opacity=".7">' + s.y + '</text><text x="' + W + '" y="' + (H - 1) + '" font-size="10" text-anchor="end" fill="currentColor" opacity=".7">' + (s.y + n - 1) + '</text></svg>';
}

// --- Panel text and the list ---------------------------------------------

function showText(){
  var fc = state.stop === FORECAST_STOP, kind = state.level === 'all' ? 'schools' : LEVEL[state.level] + ' schools';
  $('yr').innerHTML = fc ? FORECAST_YEAR + '<small>forecast</small>' : state.stop;
  var t = totals(state.stop, fc && function(v){ return !v.old; });

  if (!t.schools){ $('count').textContent = 'No separate middle schools yet in ' + state.stop + '.'; }
  else {
    $('count').innerHTML = (fc ? 'Round 4 forecast, ' : '') + t.schools + ' ' + kind + ': <b>' + pct(t.students / t.seats) + ' full</b>. ' +
      fmt(t.students) + ' students, ' + fmt(t.seats) + ' seats. ' + fmt(t.empty) + ' seats empty' + (t.over ? '; ' + fmt(t.over) + ' students over capacity elsewhere' : '') + '.';
  }

  $('when').innerHTML = fc ? 'Showing the district\'s Round 4 forecast for fall 2029 under current boundaries. &dagger; = October 2026 count, for schools Round 4 leaves out.'
    : state.stop === COUNT_YEAR ? 'Showing the count of October 13, 2026.'
    : 'Circles are schools open in ' + state.stop + ', sized by seats. Today\'s zones are outlined only: past boundaries were different.';
}

// Letters and digits only, so "el miller" finds "E. L. Miller ES"
function plain(s){ return s.toLowerCase().replace(/[^a-z0-9]/g, ''); }
var SORTS = {
  empty:function(a, b){ return a.v.filled - b.v.filled; },
  full:function(a, b){ return b.v.filled - a.v.filled; },
  name:function(a, b){ return a.s.n.localeCompare(b.s.n); }
};

// The level's schools, or while searching, every match at any level
function showList(){
  var query = plain($('search').value), rows = [];
  SCHOOLS.forEach(function(s, i){
    var v = (query ? plain(s.n).indexOf(query) >= 0 : inLevel(s)) && seatsAt(s, state.stop);
    if (v){ rows.push({i:i, s:s, v:v}); }
  });
  rows.sort(SORTS[state.sort]);

  $('found').textContent = query && !rows.length ? 'No school open in ' + stopYear() + ' matches.' : rows.length + (rows.length === 1 ? ' school' : ' schools') + (query ? ', all levels' : '');
  $('list').innerHTML = rows.map(function(r){
    return '<button class="it" data-i="' + r.i + '"><i style="background:' + color(r.v.filled) + '"></i><span>' + esc(r.s.n) + (r.v.old ? '&dagger;' : '') + '</span><em>' +
      pct(r.v.filled) + ' full &middot; ' + (r.v.empty < 0 ? fmt(-r.v.empty) + ' over' : fmt(r.v.empty) + ' empty') + '</em></button>';
  }).join('');
}
function setSort(key){
  state.sort = key;
  document.querySelectorAll('#sorts button').forEach(function(b){ b.setAttribute('aria-pressed', b.dataset.sort === key); });
  showList();
}
$('sorts').addEventListener('click', function(ev){ if (ev.target.dataset.sort){ setSort(ev.target.dataset.sort); } });

function openSchool(i){
  stop();
  var s = SCHOOLS[i];
  if (!inLevel(s)){ setLevel(s.l); }     // a search can find another level
  if (!identifying()){ infoTab.click(); } // a name in the list is a direct request
  pick(s);
  if (!map.getBounds().contains(s.at)){ map.panTo(s.at); }
}
$('list').addEventListener('click', function(ev){
  var b = ev.target.closest('.it');
  if (b){ openSchool(b.dataset.i); }
});

// Keyboard: Enter opens the first match, arrows walk the list, Escape clears
$('search').addEventListener('input', showList);
$('search').addEventListener('keydown', function(ev){
  var first = $('list').querySelector('.it');
  if (ev.key === 'Enter' && first && this.value){ openSchool(first.dataset.i); }
  if (ev.key === 'ArrowDown' && first){ ev.preventDefault(); first.focus(); }
  if (ev.key === 'Escape'){ this.value = ''; showList(); }
});
$('list').addEventListener('keydown', function(ev){
  var to = {ArrowDown:'nextElementSibling', ArrowUp:'previousElementSibling'}[ev.key];
  if (!to){ return; }
  ev.preventDefault();
  (document.activeElement[to] || (ev.key === 'ArrowUp' ? $('search') : document.activeElement)).focus();
});

// --- Chart: students against seats ------------------------------------------

var svg = $('chart'), NS = 'http://www.w3.org/2000/svg', PADX = 44, PADB = 15, PADT = 12;
function el(tag, attrs, text){
  var n = document.createElementNS(NS, tag);
  for (var k in attrs){ n.setAttribute(k, attrs[k]); }
  if (text != null){ n.textContent = text; }
  svg.appendChild(n);
  return n;
}
function chartX(stop){ return PADX + (stop - FIRST_YEAR) * (svg.clientWidth - PADX * 1.6) / (FORECAST_STOP - FIRST_YEAR); }

function drawChart(){
  var w = svg.clientWidth, h = svg.clientHeight;
  if (!w || !h){ return; }
  svg.innerHTML = '';
  var rows = [];
  for (var y = FIRST_YEAR; y <= COUNT_YEAR; y++){ var t = totals(y); if (t.schools){ rows.push({y:y, a:t.students, b:t.seats}); } }
  var top = Math.max.apply(null, rows.map(function(r){ return Math.max(r.a, r.b); }));
  var base = h - PADB, sy = function(v){ return base - (base - PADT) * v / top; };
  var ink = 'currentColor'; // follows light and dark

  // One axis, from zero, with a few round ticks
  var step = [1e4, 2e4, 5e4].filter(function(s){ return top / s <= 3; })[0] || 5e4;
  for (var v = 0; v <= top; v += step){
    el('line', {x1:PADX, x2:chartX(COUNT_YEAR), y1:sy(v), y2:sy(v), stroke:ink, 'stroke-opacity':v ? .12 : .4});
    el('text', {x:PADX - 5, y:sy(v) + 3, 'text-anchor':'end', 'font-size':10, fill:ink, opacity:.7}, v ? fmt(v) : '0');
  }

  // The gap between the lines: red while overfull, yellow while empty
  rows.slice(1).forEach(function(r, i){
    var q = rows[i];
    el('polygon', {points:[[q.y, q.a], [r.y, r.a], [r.y, r.b], [q.y, q.b]].map(function(p){ return chartX(p[0]) + ',' + sy(p[1]); }).join(' '),
      fill:q.a + r.a > q.b + r.b ? COL.over : COL.empty, opacity:.6});
  });
  [['b', '5 3'], ['a', '']].forEach(function(k){
    el('polyline', {points:rows.map(function(r){ return chartX(r.y) + ',' + sy(r[k[0]]); }).join(' '), fill:'none', stroke:ink, 'stroke-width':2, 'stroke-dasharray':k[1], 'stroke-linejoin':'round'});
  });

  var last = rows[rows.length - 1];
  el('text', {x:chartX(COUNT_YEAR) - 4, y:Math.max(9, sy(last.b) - 4), 'text-anchor':'end', 'font-size':11, fill:ink}, 'seats');
  el('text', {x:chartX(COUNT_YEAR) - 4, y:sy(last.a) + 13, 'text-anchor':'end', 'font-size':11, fill:ink}, 'students');
  for (y = FIRST_YEAR; y <= 2020; y += 10){ el('text', {x:chartX(y), y:h - 3, 'text-anchor':'middle', 'font-size':10, fill:ink, opacity:.7}, y); }

  el('line', {id:'cur', y1:0, y2:base, stroke:ink, 'stroke-width':1.5});
  markChart();
}
function markChart(){
  var c = svg.querySelector('#cur');
  if (c){ c.setAttribute('x1', chartX(state.stop)); c.setAttribute('x2', chartX(state.stop)); }
}
function stopAt(ev){
  var x = ev.clientX - svg.getBoundingClientRect().left;
  return Math.max(FIRST_YEAR, Math.min(FORECAST_STOP, Math.round(FIRST_YEAR + (x - PADX) / (chartX(FIRST_YEAR + 1) - PADX))));
}
function showTip(ev){
  var y = Math.min(stopAt(ev), COUNT_YEAR), t = totals(y), tip = $('tip');
  tip.innerHTML = '<b>' + y + '</b>: ' + (t.schools ? '<b>' + pct(t.students / t.seats) + '</b> full<br><b>' + fmt(t.students) + '</b> students<br><b>' + fmt(t.seats) + '</b> seats' : 'none');
  tip.style.display = 'block';
  tip.style.left = Math.min(chartX(y) + 8, svg.clientWidth - tip.offsetWidth - 2) + 'px';
}
svg.addEventListener('pointerdown', function(ev){ stop(); go(stopAt(ev)); svg.setPointerCapture(ev.pointerId); });
svg.addEventListener('pointermove', function(ev){ showTip(ev); if (ev.buttons){ go(stopAt(ev)); } });
svg.addEventListener('pointerleave', function(){ $('tip').style.display = 'none'; });
window.addEventListener('resize', drawChart);
new ResizeObserver(drawChart).observe(svg);

// --- Controls ---------------------------------------------------------------

function draw(){ drawZones(); drawDots(); showText(); showList(); }
function go(to){
  if (to === state.stop){ return; }
  var refill = zonesFilled() || to >= COUNT_YEAR;
  state.stop = to;
  $('slider').value = to;
  if (refill){ drawZones(); } // past years share the same thin lines
  drawDots(); showText(); showList(); markChart(); showInfo();
}
function setLevel(level){
  state.level = level;
  document.querySelectorAll('#levels button').forEach(function(b){ b.setAttribute('aria-pressed', b.dataset.level === level); });
  if (picked && picked.s && !inLevel(picked)){ picked = null; }
  nameLabels(); draw(); drawChart(); showInfo();
}

var timer = null, speed = dock.speed($('play'));
function next(){
  if (state.stop >= FORECAST_STOP){ stop(); return; }
  go(state.stop + 1);
  timer = setTimeout(next, (state.stop === COUNT_YEAR ? HOLD_MS : PLAY_MS) / speed());
}
function stop(){ clearTimeout(timer); timer = null; $('play').innerHTML = '&#9654; Play'; $('play').setAttribute('aria-label', 'Play'); }
$('play').addEventListener('click', function(){
  if (timer){ stop(); return; }
  if (state.stop >= COUNT_YEAR){ go(FIRST_YEAR); } // from today, replay the whole story
  $('play').innerHTML = '&#10074;&#10074; Pause'; $('play').setAttribute('aria-label', 'Pause');
  timer = setTimeout(next, PLAY_MS / speed());
});
$('slider').min = FIRST_YEAR; $('slider').max = FORECAST_STOP; $('slider').value = state.stop;
$('slider').addEventListener('input', function(){ stop(); go(+this.value); });
$('levels').addEventListener('click', function(ev){ if (ev.target.dataset.level){ setLevel(ev.target.dataset.level); } });

$('layers').addEventListener('change', function(ev){
  var k = ev.target.dataset.layer;
  on[k] = ev.target.checked;
  if (k === 'cha'){ groups.cha[on.cha ? 'addTo' : 'removeFrom'](map); return; }
  drawZones(); drawDots();
});
$('layers').addEventListener('click', function(ev){
  var b = ev.target.closest('[data-cat]');
  if (!b){ return; }
  on[b.dataset.cat] = !on[b.dataset.cat];
  b.setAttribute('aria-pressed', on[b.dataset.cat]);
  drawZones(); drawDots();
});

function about(open){ $('about').style.display = open ? 'flex' : 'none'; }
$('aboutBtn').addEventListener('click', function(){ about(true); });
$('closeAbout').addEventListener('click', function(){ about(false); });
$('about').addEventListener('click', function(ev){ if (ev.target === this){ about(false); } });
document.addEventListener('keydown', function(ev){ if (ev.key === 'Escape'){ about(false); } });

// Legend ramp and the poverty line, from the same numbers the map uses
var steps = [];
for (var i = 0; i <= 25; i++){ steps.push(color(1.4 - i * .04)); }
document.querySelector('#ramp i').style.background = 'linear-gradient(90deg,' + steps.join() + ')';
document.querySelector('[data-cat="poor"]').textContent = POOR_LINE + '%+ of residents poor';
document.querySelector('.poor-line').textContent = POOR_LINE;

// A link can open a level and year: #ms/1998
var hash = location.hash.slice(1).split('/');
if (+hash[1] >= FIRST_YEAR){ state.stop = Math.min(+hash[1], FORECAST_STOP); $('slider').value = state.stop; }
setLevel(LEVEL[hash[0]] ? hash[0] : 'es');
setSort(state.sort);

// For the tour (tour-steps.js)
window.Seats = {
  level:setLevel,
  go:function(to){ stop(); go(to); },
  school:function(id){ var i = SCHOOLS.findIndex(function(s){ return s.id === id; }); if (i >= 0){ openSchool(i); } },
  COUNT_YEAR:COUNT_YEAR, FIRST_YEAR:FIRST_YEAR
};
})();
