// The planner's page: settings, workers, map, comparison grid and numbers.
//
//   presets + your settings ──► worker pool (solver.js) ──► results
//                                                            │
//        map (one plan, one level, one year) ◄───────────────┤
//        compare grid (every plan at a glance) ◄─────────────┤
//        actions by phase, numbers by year ◄─────────────────┘
(function(){
'use strict';

var LEVELS = ['es', 'ms', 'hs'], LEVEL_NAME = ['elementary', 'middle', 'high'];
var MILESTONES = [2026, 2031, 2036, 2046];      // 2026 is today's count; the rest are solved
var PLACES = BUILDINGS.concat(SITES.map(function(s){ return Object.assign({site:true}, s); }));
var WORKERS = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
var PHONE_W = 700;
var ALL = {convert:true, swap:true, close:true, add:true, build:true};
var REASSIGN = {convert:true, swap:true};

// The superintendent's recommendation (Engagement Session 4, December 2026): its
// building changes; its zones are in plan-data.js (SUPT), by block
var SUPT_PLAN = {changes:[
  {id:325, use:null, cap:0, type:'close', from:'es', phase:1,
    why:'The recommendation closes Cary Reynolds Elementary, whose program now uses the Nancy Creek building, and spreads its zone among nearby schools.'},
  {id:140, use:'ms', cap:1080, type:'convert', from:'es', phase:1,
    why:'The recommendation converts John Lewis Elementary into a middle school, Cross Keys MS, with 1,080 seats, and moves its elementary students to nearby schools.'},
  {id:284, use:'es', cap:1056, type:'add', seats:456, phase:1,
    why:'The recommendation joins Montgomery Elementary with the Nancy Creek building as one school on two campuses, 1,056 seats in all.'}
]};

var PRESETS = [
  {key:'today', name:'Today', note:'No changes. Today\'s buildings and zones, tested against the students expected each year. The yardstick for every other plan.'},
  {key:'supt', name:'Superintendent\'s recommendation', note:'The district\'s own plan of December 2026 for the six crowded northern clusters, once fully in place in fall 2029: new zones; Cary Reynolds closes; John Lewis becomes Cross Keys Middle; Montgomery adds the Nancy Creek building. Zones elsewhere stay as today. Priced exactly as drawn, not solved.', s:{fixed:SUPT_PLAN}},
  {key:'reassign', name:'Reassign only', note:'Only the zone lines move: nothing is built and no school closes. A building may switch level, say from elementary to middle, if that helps.', s:{allow:REASSIGN}},
  {key:'ladder', name:'Reassign, then build', note:'Starts from plan {reassign}, then may also close schools, add seats or build new ones where that lowers the cost further. Shows what building adds once the free fixes are used up.', s:{allow:ALL}, from:'reassign'},
  {key:'all', name:'Everything allowed', note:'Every kind of change is open at once: zone lines, level changes, closures, added seats and new schools, with all sliders at the standard 1×.', s:{allow:ALL}},
  {key:'open', name:'Keep every school open', note:'Like plan {all}, but no school may close.', s:{allow:{convert:true, swap:true, add:true, build:true}}},
  {key:'calm', name:'Least disruption', note:'Like plan {all}, but moving a student or closing a school counts four times as much, so it changes as little as it can.', s:{allow:ALL, knobs:{stability:4}}},
  {key:'trips', name:'Shortest trips', note:'Like plan {all}, but every kilometer of the trip to school counts three times as much.', s:{allow:ALL, knobs:{trips:3}}},
  {key:'fair', name:'Fairness first', note:'Like plan {all}, but long trips from poor areas, and closing the schools that serve them, count three times as much.', s:{allow:ALL, knobs:{equity:3}}},
  {key:'lean', name:'Lowest running cost', note:'Like plan {all}, but empty seats count twice and running buildings 1.5 times as much, so it favors fewer, fuller buildings.', s:{allow:ALL, knobs:{empty:2, running:1.5}}},
  {key:'feederfree', name:'Feeders ignored', note:'Like plan {reassign}, but classmates moving up to the same next school counts for nothing.', s:{allow:REASSIGN, knobs:{feeder:0}}},
  {key:'feederstrict', name:'Feeders kept strictly', note:'Like plan {reassign}, but splitting classmates between next schools counts four times as much.', s:{allow:REASSIGN, knobs:{feeder:4}}},
  {key:'mine', name:'My plan', note:'Your own plan: the sliders and switches under “Your settings”. Press “Solve my plan”.'},
  // Not shown as plans: the rest of the feeder trade-off table
  {key:'feederhalf', hidden:true, s:{allow:REASSIGN, knobs:{feeder:0.5}}},
  {key:'feederdouble', hidden:true, s:{allow:REASSIGN, knobs:{feeder:2}}}
];
var SHOWN = PRESETS.filter(function(p){ return !p.hidden; });
SHOWN.forEach(function(p, i){ p.n = i + 1; p.label = p.n + '. ' + p.name; });
var NUMBER = {};
SHOWN.forEach(function(p){ NUMBER[p.key] = p.n; });
SHOWN.forEach(function(p){ p.note = p.note.replace(/\{(\w+)\}/g, function(x, k){ return NUMBER[k]; }); });   // numbered, so notes can say "like plan 4"
var FEEDER_STEPS = [['feederfree', 0], ['feederhalf', 0.5], ['reassign', 1], ['feederdouble', 2], ['feederstrict', 4]];

var KNOBS = [
  {k:'trips', name:'Trips', unit:'$250 per student-km'},
  {k:'crowding', name:'Temporary classrooms', unit:'$3,000 per student over capacity'},
  {k:'empty', name:'Empty seats', unit:'$600 per seat'},
  {k:'running', name:'Running buildings', unit:'$1M per school, plus repairs'},
  {k:'building', name:'Building costs', unit:'$45,000 to $80,000 a seat'},
  {k:'stability', name:'Disruption', unit:'$1,000 per student moved, $600,000 per closure'},
  {k:'feeder', name:'Feeder patterns', unit:'$1,600 per student who moves up without most classmates'},
  {k:'whole', name:'Zones in one piece', unit:'$3,000 per split'},
  {k:'equity', name:'Fairness to poor areas', unit:'trips from poor areas 1.5 times'}
];
var ALLOW = [
  {k:'convert', name:'Change a building\'s level', also:'swap'},
  {k:'close', name:'Close schools'},
  {k:'add', name:'Add permanent seats'},
  {k:'build', name:'New schools on district land'}
];

var state = {pick:'reassign', level:0, year:2031, today:false, moves:false, nums:true, dip:true, pov:true};
var results = {}, running = {};

function $(id){ return document.getElementById(id); }
function esc(s){ return String(s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;'}[c]; }); }
function fmt(n){ return Math.round(n).toLocaleString('en-US'); }
function money(n){ return '$' + (n / 1e6).toFixed(1) + 'M'; }
function pct(x){ return Math.round(x * 100) + '%'; }

// --- Color: red over, green full, yellow empty (as in DeKalb's Empty Seats) --

var RAMP = [[.4, '#ffe234'], [.9, '#4fae5a'], [1, '#4fae5a'], [1.0001, '#f0987a'], [1.4, '#b5121b']];
function toLab(hex){
  var c = [1, 3, 5].map(function(i){ var v = parseInt(hex.substr(i, 2), 16) / 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); });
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
var LABS = RAMP.map(function(s){ return {at:s[0], lab:toLab(s[1])}; });
function color(filled){
  var x = Math.max(LABS[0].at, Math.min(LABS[LABS.length - 1].at, filled)), i = 1;
  while (LABS[i].at < x){ i++; }
  var a = LABS[i - 1], b = LABS[i], t = (x - a.at) / (b.at - a.at);
  return toRgb(a.lab.map(function(v, k){ return v + (b.lab[k] - v) * t; }));
}

// Outer rings of a block's shape; an empty shape gives none
function outerRings(g){
  var polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates || [];
  return polys.filter(function(p){ return p && p[0] && p[0].length; }).map(function(p){ return p[0]; });
}

// --- Reading a result ---------------------------------------------------------

var placeAt = {};
PLACES.forEach(function(p, j){ placeAt[p.id] = j; });
var y = function(year){ return MILESTONES.indexOf(year) - 1; };   // index into a result's milestones

// Today, as counted in October 2026: every unit at its school
var TODAY = (function(){
  var use = PLACES.map(function(p){ return p.site || p.id >= 9000 ? null : [p.l, p.capNow || p.cap]; });
  var assign = LEVELS.map(function(lv, k){ return UNITS.map(function(u){ return u.now[k] in placeAt ? placeAt[u.now[k]] : -1; }); });
  var loads = LEVELS.map(function(){ return {}; });
  PLACES.forEach(function(p){ if (!p.site && p.id < 9000 && p.zoned){ loads[LEVELS.indexOf(p.l)][p.id] = [p.enr]; } });
  return {use:use, assign:assign, loads:loads};
})();

// What a plan holds for the shown level and year: zones, loads, seats
function view(key){
  var r = results[key === 'today' ? 'reassign' : key];
  if (key === 'today'){ return r ? {plan:r.base, today:true} : null; }
  return r ? {plan:r.plan, result:r} : null;
}
function loadOf(plan, id, k, year){
  if (year === 2026){ var p = PLACES[placeAt[id]]; return p.l === LEVELS[k] && !p.site ? p.enr : 0; }
  var l = plan.loads[k][id];
  return l ? l[y(year)] : 0;
}
function seatsOf(plan, j, year){
  if (year === 2026){ return TODAY.use[j] ? TODAY.use[j][1] : 0; }
  return plan.use[j] ? plan.use[j][1] : 0;
}
function assignOf(plan, k, i, year){ return year === 2026 || state.today ? TODAY.assign[k][i] : plan.assign[k][i]; }
function useOf(plan, j, year){ return year === 2026 ? TODAY.use[j] : plan.use[j]; }

// --- Workers ------------------------------------------------------------------

var pool = [], queue = [], jobs = {}, nextId = 1;
for (var w = 0; w < WORKERS; w++){
  var worker = new Worker('worker.js');
  worker.busy = false;
  worker.onmessage = finished;
  pool.push(worker);
}
function solve(key, settings){
  running[key] = true;
  queue.push({key:key, settings:settings});
  drain();
}
function drain(){
  pool.forEach(function(worker){
    if (worker.busy || !queue.length){ return; }
    var job = queue.shift(), id = nextId++;
    jobs[id] = job.key;
    worker.busy = true;
    worker.postMessage({id:id, settings:job.settings});
  });
}
function finished(e){
  var key = jobs[e.data.id];
  if (!e.data.result){
    if (key === 'mine'){ $('status').textContent = 'Solving: round ' + e.data.round + ', ' + money(e.data.total) + ' a year so far'; }
    return;
  }
  this.busy = false;
  delete running[key];
  results[key] = e.data.result;
  PRESETS.forEach(function(p){
    if (p.from === key && !results[p.key]){ solve(p.key, settingsFor(p)); }   // the ladder's second step
  });
  if (key === 'mine'){ $('status').textContent = 'Solved.'; $('run').disabled = false; }
  progress();
  drain();
  refresh();
}
function settingsFor(p){
  var s = Object.assign({scenario:$('scenario').value, committed:true, knobs:{}}, p.s);
  if (p.from){ s.from = results[p.from].plan; }
  return s;
}
function solveAll(){
  results = {};
  // The quick one first: it shows the main finding within a second or two
  PRESETS.forEach(function(p){ if (p.s && !p.from){ solve(p.key, settingsFor(p)); } });
  progress();
}
function progress(){
  var total = PRESETS.filter(function(p){ return p.s; }).length;
  var done = PRESETS.filter(function(p){ return p.s && results[p.key]; }).length;
  $('solving').textContent = done < total ? 'Solving the preset plans: ' + done + ' of ' + total + ' done.' : '';
}

// --- Map ------------------------------------------------------------------------

var BOTTOM = '170px';
dock.panel({id:'title', side:'left', width:380, bottom:BOTTOM});
dock.panel({id:'info', side:'right', width:300, bottom:BOTTOM});
var infoTab = document.querySelectorAll('.dock-tab')[1];
var map = L.map('map', {zoomSnap:.25, maxZoom:17, preferCanvas:true});
var ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
L.tileLayer(ESRI + 'Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {maxNativeZoom:16, maxZoom:17,
  attribution:'Esri, HERE, Garmin, &copy; OpenStreetMap contributors | Data: DeKalb County School District, Atlanta Regional Commission, CDC/ATSDR'}).addTo(map);
locateMe(map, {zoom:function(){ return 14; }, area:[[33.6, -84.36], [33.98, -84.0]], place:'DeKalb County'});

var canvas = L.canvas({padding:.3});
var unitLayers = UNITS.map(function(u, i){
  var layer = L.geoJSON(u.shape, {renderer:canvas, smoothFactor:.5, style:{weight:0, fillOpacity:.65}});
  // Pointing anywhere in a zone shows that zone's school, as in "Today and history"
  layer.bindTooltip(function(){ var j = zoneAt(i); return j >= 0 ? esc(PLACES[j].n) : ''; }, {sticky:true});
  layer.on('mouseover click', function(){ if (identifying()){ showZone(i); } });
  return layer.addTo(map);
});

// The school whose zone holds block i, for the level and year shown
function zoneAt(i){
  var v = view(state.pick), plan = v ? v.plan : TODAY, year = v ? state.year : 2026;
  return assignOf(plan, state.level, i, year);
}

// Outline of one school's zone: the block edges where it meets another zone
var zoneRing = L.polyline([], {renderer:canvas, color:'#000', weight:3.5, interactive:false});   // on the map once it has a view
var blockAt = {};
UNITS.forEach(function(u, i){ blockAt[u.id] = i; });
function outlineZone(j){
  var line = [];
  if (j >= 0){
    EDGES.forEach(function(e){
      var a = blockAt[e[0]], b = blockAt[e[1]];
      if (a == null || b == null){ return; }
      if ((zoneAt(a) === j) !== (zoneAt(b) === j)){ line.push(e[2].map(function(q){ return [q[1], q[0]]; })); }
    });
  }
  zoneRing.setLatLngs(line);
}

var shownZone = -1;
function clearZone(){ shownZone = -1; zoneRing.setLatLngs([]); }
function showZone(i){
  var j = zoneAt(i);
  if (j < 0){ return; }
  if (j !== shownZone){ outlineZone(j); shownZone = j; }
  showPlace(j);
  $('detail').insertAdjacentHTML('beforeend', blockLine(i));
}
map.fitBounds(L.featureGroup(unitLayers).getBounds(), {padding:[6, 6]});
zoneRing.addTo(map);

// Same look as "Today and history": solid zones, thin dark lines, small school dots, empty seats in the middle
var lines = L.polyline([], {renderer:canvas, color:'#333', weight:1, interactive:false}).addTo(map);
var moveLines = L.polyline([], {renderer:canvas, color:'#000', weight:.8, dashArray:'2 3', interactive:false}).addTo(map);
map.createPane('schools').style.zIndex = 450;
var svg = L.svg({pane:'schools'});
var marks = PLACES.map(function(p, j){
  var dot = L.circleMarker(p.at, {renderer:svg, pane:'schools', radius:5, weight:1.5, color:'#222', fillOpacity:.95});
  dot.bindTooltip(esc(p.n));
  dot.on('mouseover click', function(){ if (identifying()){ showPlace(j); } });
  return dot;
});
var badges = L.layerGroup().addTo(map);

// Poverty and no-diploma areas, hatched (hatch.js) in their own pane above the
// zones. They stay put from plan to plan, so you can see where zone lines cut
// through poor neighborhoods. Same rules as "Today and history".
map.createPane('hatch').style.zIndex = 420;
map.getPane('hatch').style.pointerEvents = 'none';
var hatchPen = L.svg({pane:'hatch'});
var flagLayers = {
  pov:L.geoJSON(FLAG_SHAPES.pov, {renderer:hatchPen, pane:'hatch', style:Hatch.style('pov')}),
  dip:L.geoJSON(FLAG_SHAPES.dip, {renderer:hatchPen, pane:'hatch', style:Hatch.style('dip')})
};
function drawFlags(){
  ['pov', 'dip'].forEach(function(k){ flagLayers[k].removeFrom(map); if (state[k]){ flagLayers[k].addTo(map); } });
  Hatch.into(hatchPen._container);
}
drawFlags();
var nums = L.layerGroup().addTo(map);
var LABEL_H = 14, LABEL_CH = 7.2;   // a number's height and width per letter, px
map.on('zoomend', function(){ drawMap(); });

function identifying(){ return !document.body.classList.contains('no-right'); }

function drawMap(){
  var v = view(state.pick), k = state.level, year = state.year;
  if (!v){ v = {plan:TODAY, today:true}; year = 2026; }   // until the plan is solved, today's zones
  var plan = v.plan, full = {};
  PLACES.forEach(function(p, j){
    var asToday = state.today || plan === TODAY;
    var seats = seatsOf(plan, j, asToday ? 2026 : year);
    full[j] = seats ? loadOf(asToday ? TODAY : plan, p.id, k, asToday ? 2026 : year) / seats : 0;
  });

  // Areas: the color of the school they go to
  UNITS.forEach(function(u, i){
    var j = assignOf(plan, k, i, year);
    unitLayers[i].setStyle({fillColor:j >= 0 ? color(full[j]) : '#ccc', fillOpacity:.72});
  });

  // Zone lines where neighbors go to different schools; dotted where an area changes school
  var zone = [], moved = [];
  var at = {};
  UNITS.forEach(function(u, i){ at[u.id] = i; });
  if (state.today || plan === TODAY || year === 2026){
    // Today's zones: the district's own lines, as in "Today and history"
    ZONE_LINES[LEVELS[k]].forEach(function(ring){ zone.push(ring.map(function(q){ return [q[1], q[0]]; })); });
  } else {
    EDGES.forEach(function(e){
      var a = at[e[0]], b = at[e[1]];
      if (a == null || b == null){ return; }
      if (assignOf(plan, k, a, year) !== assignOf(plan, k, b, year)){ zone.push(e[2].map(function(q){ return [q[1], q[0]]; })); }
    });
  }
  if (state.moves && !state.today && year !== 2026 && plan !== TODAY){
    UNITS.forEach(function(u, i){
      if (u.d[k] > 0 && plan.assign[k][i] !== TODAY.assign[k][i]){
        outerRings(u.shape).forEach(function(ring){ moved.push(ring.map(function(q){ return [q[1], q[0]]; })); });
      }
    });
  }
  lines.setLatLngs(zone);
  moveLines.setLatLngs(moved);

  // Schools of this level; closed ones grey; actions get a badge
  badges.clearLayers();
  var act = {};
  if (v.result && !state.today){ v.result.actions.forEach(function(a){ act[a.id] = a; }); }
  PLACES.forEach(function(p, j){
    var use = useOf(state.today || plan === TODAY ? TODAY : plan, j, state.today || plan === TODAY ? 2026 : year), a = act[p.id];
    var here = use && use[0] === LEVELS[k];
    var shown = here || a && (a.from === LEVELS[k] || a.to === LEVELS[k]);
    if (!shown){ marks[j].remove(); return; }
    // Zoned schools: a small dark dot, their zone carries the color. Magnets and theme schools: colored
    var zoned = p.zoned && here;
    marks[j].setRadius(a ? 6 : zoned ? 2.5 : Math.max(4, Math.sqrt(use ? use[1] : 400) * .2))
      .setStyle({fillColor:zoned ? '#222' : here ? color(full[j]) : '#999', color:a ? '#000' : zoned ? '#fff' : '#222', weight:a ? 2.5 : 1, dashArray:here ? null : '3 2'})
      .addTo(map);
    if (a){
      var text = {close:'closes', convert:LEVELS[k] === a.to ? 'becomes ' + LEVEL_NAME[LEVELS.indexOf(a.to)] : 'now ' + LEVEL_NAME[LEVELS.indexOf(a.to)], add:'+' + a.seats + ' seats', new:'new'}[a.type];
      L.marker(p.at, {interactive:false, keyboard:false, icon:L.divIcon({className:'badge', iconSize:[0, 0],
        html:'<div class="tag ' + a.type + '" style="transform:translate(-50%,-160%)">' + esc(text) + '</div>'})}).addTo(badges);
    }
  });

  drawNums(plan, k, year, full);
  if (shownZone >= 0){ outlineZone(shownZone); }   // the outlined zone follows the plan, level and year
}

// Empty seats in the middle of each zone, as in "Today and history"; where two
// would overlap, the larger number stays
function drawNums(plan, k, year, full){
  nums.clearLayers();
  if (!state.nums){ return; }
  var asToday = state.today || plan === TODAY, mid = {};
  UNITS.forEach(function(u, i){
    var j = assignOf(plan, k, i, year), w = u.d[k] + 0.01;
    if (j < 0){ return; }
    var m = mid[j] || (mid[j] = [0, 0, 0]);
    m[0] += u.at[0] * w; m[1] += u.at[1] * w; m[2] += w;
  });
  var labels = Object.keys(mid).map(function(j){
    var p = PLACES[j], seats = seatsOf(plan, j, asToday ? 2026 : year);
    if (!seats || !p.zoned){ return null; }
    var empty = Math.round(seats - full[j] * seats), text = empty < 0 ? fmt(-empty) + ' over' : fmt(empty);
    var at = [mid[j][0] / mid[j][2], mid[j][1] / mid[j][2]];
    return {at:at, px:map.latLngToContainerPoint(at), text:text, size:Math.abs(empty), w:(text.length + 1) * LABEL_CH};
  }).filter(Boolean).sort(function(a, b){ return b.size - a.size; });
  var kept = [];
  labels.forEach(function(l){
    if (kept.some(function(o){ return Math.abs(o.px.x - l.px.x) < (o.w + l.w) / 2 && Math.abs(o.px.y - l.px.y) < LABEL_H; })){ return; }
    kept.push(l);
    L.marker(l.at, {interactive:false, keyboard:false, icon:L.divIcon({className:'num', iconSize:[0, 0], html:'<div>' + esc(l.text) + '</div>'})}).addTo(nums);
  });
}

// --- Details panel ------------------------------------------------------------

// Small print under the zone: the block under the pointer, and whether this plan moves it
function blockLine(i){
  var u = UNITS[i], v = view(state.pick), k = state.level;
  var now = TODAY.assign[k][i], then = v && !v.today ? v.plan.assign[k][i] : now;
  var flags = [u.poor && 'poverty is a major issue', u.dip && 'no high school diploma is a top-3 structural driver'].filter(Boolean);
  return '<div class="lbl" style="margin-top:12px;border-top:1px solid var(--line);padding-top:6px">Under the pointer: ' + (Math.round(u.d[k]) === 1 ? 'about 1 ' + LEVEL_NAME[k] + ' student lives' : Math.round(u.d[k]) ? 'about ' + Math.round(u.d[k]) + ' ' + LEVEL_NAME[k] + ' students live' : 'no ' + LEVEL_NAME[k] + ' students live') + ' in this census block' +
    (then !== now && now >= 0 && then >= 0 ? '; this plan moves it from ' + esc(PLACES[now].n) + ' to ' + esc(PLACES[then].n) : '') + '.' +
    (flags.length ? ' Here ' + flags.join(', and ') + '.' : '') + '</div>';
}

function showPlace(j){
  var p = PLACES[j], v = view(state.pick), plan = v && v.plan, a = null;
  if (v && v.result){ v.result.actions.forEach(function(x){ if (x.id === p.id){ a = x; } }); }
  var html = '<h2>' + esc(p.n) + '</h2>';
  html += p.site ? '<span class="lbl">District land, ' + p.acres + ' acres, vacant</span>'
    : '<span class="lbl">' + LEVEL_NAME[LEVELS.indexOf(p.l)] + ' school' + (p.zoned ? '' : ', no zone') + ' &middot; built ' + p.built + '</span>' +
      '<div>Today: ' + fmt(p.enr) + ' students, ' + fmt(p.capNow || p.cap) + ' seats (' + pct(p.enr / (p.capNow || p.cap)) + ' full)' + (p.port ? ', ' + p.port + ' portable classrooms' : '') +
      '. Condition ' + pct(p.fca) + ', fitness for teaching ' + pct(p.esa) + '.</div>' + (p.note ? '<div class="lbl">' + esc(p.note) + '</div>' : '');
  if (a){ html += '<div class="big"><span class="tag ' + a.type + '">P' + a.phase + '</span>' + esc(actionTitle(a)) + '</div><div>' + esc(a.why) + '</div>'; }
  if (plan && plan.use[j]){
    var k = LEVELS.indexOf(plan.use[j][0]), load = plan.loads[k][p.id] || [0, 0, 0], cap = plan.use[j][1];
    html += '<table><tr><th>Plan</th><th>2031</th><th>2036</th><th>2046</th></tr><tr><td>Students</td>' + load.map(function(n){ return '<td>' + fmt(n) + '</td>'; }).join('') +
      '</tr><tr><td>Full</td>' + load.map(function(n){ return '<td>' + pct(n / cap) + '</td>'; }).join('') + '</tr></table><div class="lbl">' + fmt(cap) + ' ' + LEVEL_NAME[k] + ' seats in the plan</div>';
  } else if (plan && !p.site){ html += '<div><b>Closed in this plan.</b></div>'; }
  $('detail').innerHTML = html;
}

function actionTitle(a){
  if (a.type === 'close'){ return a.name + ' closes'; }
  if (a.type === 'convert'){ return a.name + ' becomes a ' + LEVEL_NAME[LEVELS.indexOf(a.to)] + ' school'; }
  if (a.type === 'add'){ return a.name + ': ' + a.seats + ' more seats'; }
  return 'New ' + LEVEL_NAME[LEVELS.indexOf(a.to)] + ' school: ' + a.name;
}

// --- Left panel: verdict and actions --------------------------------------------

function verdict(key){
  var r = results[key === 'today' ? 'reassign' : key];
  if (!r){ return running[key] || key === 'mine' && !results.mine ? '<span class="note">' + (key === 'mine' ? 'Set the sliders and press Solve.' : 'Solving&hellip;') + '</span>' : ''; }
  var p = key === 'today' ? r.base : r.plan, b = r.base;
  var count = {};
  r.actions.forEach(function(a){ count[a.type] = (count[a.type] || 0) + 1; });
  if (key === 'today'){
    return 'Doing nothing costs <b>' + money(b.standard.total) + '</b> a year at standard prices and leaves <b>' + fmt(b.portableYears) + '</b> student-years in temporary classrooms, 2027&ndash;2046.';
  }
  var text = '<b>' + money(p.standard.total) + '</b> a year against ' + money(b.standard.total) + ' for doing nothing, both at standard prices. ' +
    'Student-years in temporary classrooms, 2027&ndash;2046: <b>' + fmt(p.portableYears) + '</b> (' + fmt(b.portableYears) + ' if nothing changes). ' +
    '<b>' + fmt(p.moved) + '</b> students change school; <b>' + p.schools + '</b> schools open (117 today). ' +
    'Feeders split: <b>' + p.splits[0] + '</b> elementary and <b>' + p.splits[1] + '</b> middle schools send students on to more than one school (today ' + b.splits[0] + ' and ' + b.splits[1] + ').';
  var changes = [count.close && count.close + ' closures', count.convert && count.convert + ' level changes', count.add && count.add + ' additions', count.new && count.new + ' new schools'].filter(Boolean);
  text += ' ' + (changes.length ? 'Building changes: ' + changes.join(', ') + '.' : 'No building changes: zones alone.');
  if (key === 'ladder' && results.reassign){
    text += ' Building on "Reassign only" adds ' + money(p.parts.building) + ' a year of construction and saves ' + money(results.reassign.plan.standard.total - p.standard.total) + ' a year in all.';
  }
  return text;
}

function drawActions(){
  var v = view(state.pick), box = $('actions');
  if (!v || !v.result || state.pick === 'today'){ box.innerHTML = '<p class="note">' + (state.pick === 'today' ? 'Nothing changes.' : '') + '</p>'; return; }
  var by = {1:[], 2:[], 3:[]};
  v.result.actions.forEach(function(a){ by[a.phase].push(a); });
  var names = {1:'Phase 1, 2027&ndash;2031', 2:'Phase 2, 2032&ndash;2036', 3:'Phase 3, 2037&ndash;2046'};
  var html = '<p class="note">Every plan starts by redrawing zones in phase 1. ' + fmt(v.plan.moved) + ' students change school.</p>';
  [1, 2, 3].forEach(function(n){
    if (!by[n].length){ return; }
    html += '<h3>' + names[n] + '</h3>' + by[n].map(function(a){
      return '<button class="act" data-id="' + a.id + '"><span class="tag ' + a.type + '">' + {close:'&times;', convert:'&harr;', add:'+', new:'&#9733;'}[a.type] + '</span>' + esc(actionTitle(a)) + '</button>';
    }).join('');
  });
  if (!v.result.actions.length){ html += '<p class="note">No building changes. Zones alone.</p>'; }
  box.innerHTML = html;
}
$('actions').addEventListener('mouseover', function(ev){
  var b = ev.target.closest('.act');
  if (b && identifying()){ showPlace(placeAt[+b.dataset.id]); }
});
$('actions').addEventListener('click', function(ev){
  var b = ev.target.closest('.act');
  if (!b){ return; }
  if (!identifying()){ infoTab.click(); }
  var j = placeAt[+b.dataset.id], p = PLACES[j], a = view(state.pick).result.actions.filter(function(x){ return x.id === p.id; })[0];
  showPlace(j);
  if (a && a.to && LEVELS.indexOf(a.to) !== state.level && a.type !== 'close'){ setLevel(LEVELS.indexOf(a.to)); }
  map.setView(p.at, Math.max(map.getZoom(), 13));
});

// --- Bottom: years and numbers --------------------------------------------------

$('yrs').innerHTML = MILESTONES.map(function(yr){ return '<button data-year="' + yr + '">' + (yr === 2026 ? '2026 today' : yr) + '</button>'; }).join('');
$('yrs').addEventListener('click', function(ev){ if (ev.target.dataset.year){ state.year = +ev.target.dataset.year; refresh(); } });

function drawNumbers(){
  document.querySelectorAll('#yrs button').forEach(function(b){ b.setAttribute('aria-pressed', +b.dataset.year === state.year); });
  var v = view(state.pick), k = state.level, r = results[state.pick === 'today' ? 'reassign' : state.pick];
  if (!v || !r){ $('kpi').innerHTML = ''; $('headline').textContent = ''; return; }
  var plan = v.plan, base = r.base;
  function row(label, fn, fmtFn){
    return '<tr><td>' + label + '</td>' + MILESTONES.map(function(yr, i){
      if (yr === 2026){ return '<td>' + fmtFn(fn(null, -1)) + '</td>'; }
      return '<td>' + fmtFn(fn(plan, i - 1)) + (v.today ? '' : ' <span class="now">(' + fmtFn(fn(base, i - 1)) + ')</span>') + '</td>';
    }).join('') + '</tr>';
  }
  var now = {students:0, seats:0, over:0};
  PLACES.forEach(function(p){ if (!p.site && p.id < 9000 && p.zoned && p.l === LEVELS[k]){ now.students += p.enr; now.seats += p.capNow || p.cap; now.over += Math.max(0, p.enr - (p.capNow || p.cap)); } });
  function pick(name){ return function(p, i){ return p ? p.totals[i][name][k] : now[name]; }; }
  $('kpi').innerHTML = '<tr><th>' + LEVEL_NAME[k][0].toUpperCase() + LEVEL_NAME[k].slice(1) + ' schools' + (v.today ? '' : ' <span class="now">(if nothing changes)</span>') + '</th>' +
    MILESTONES.map(function(yr){ return '<th>' + yr + '</th>'; }).join('') + '</tr>' +
    row('Students', pick('students'), fmt) + row('Seats', pick('seats'), fmt) +
    row('Full', function(p, i){ return p ? p.totals[i].students[k] / p.totals[i].seats[k] : now.students / now.seats; }, pct) +
    row('Students over capacity', pick('over'), fmt) +
    row('Average trip, all levels (km)', function(p, i){ return p ? p.totals[i].km : r.base.totals[0].km; }, function(x){ return x.toFixed(1); });
  $('headline').innerHTML = esc(SHOWN.filter(function(p){ return p.key === state.pick; })[0].label) + (state.today ? ': today\'s zones' : '');
}

// --- Compare plans ----------------------------------------------------------------

var BOUNDS = (function(){
  var b = [90, 180, -90, -180];
  UNITS.forEach(function(u){ b[0] = Math.min(b[0], u.at[0]); b[1] = Math.min(b[1], u.at[1]); b[2] = Math.max(b[2], u.at[0]); b[3] = Math.max(b[3], u.at[1]); });
  return b;
})();

function drawGrid(){
  var grid = $('grid');
  if (grid.hidden){ return; }
  grid.innerHTML = SHOWN.map(function(p){
    return '<button class="tile' + (p.key === state.pick ? ' on' : '') + '" data-key="' + p.key + '"><h3>' + esc(p.label) + '</h3><p>' + esc(p.note) + '</p><canvas width="420" height="420"></canvas><div class="stats"></div></button>';
  }).join('');
  grid.querySelectorAll('.tile').forEach(function(tile){ drawTile(tile, tile.dataset.key); });
}

function drawTile(tile, key){
  var v = view(key), cv = tile.querySelector('canvas'), ctx = cv.getContext('2d'), k = state.level, year = state.year === 2026 ? 2031 : state.year;
  if (!v){ tile.querySelector('.stats').innerHTML = '<div class="wait">' + (running[key] ? 'Solving&hellip;' : key === 'mine' ? 'Press "Solve my plan".' : 'Waiting&hellip;') + '</div>'; return; }
  var plan = v.plan, W = cv.width, H = cv.height, pad = 8;
  var cosLat = Math.cos((BOUNDS[0] + BOUNDS[2]) / 2 * Math.PI / 180);
  var sx = (W - 2 * pad) / ((BOUNDS[3] - BOUNDS[1]) * cosLat), sy = (H - 2 * pad) / (BOUNDS[2] - BOUNDS[0]), s = Math.min(sx, sy);
  function px(q){ return [pad + (q[0] - BOUNDS[1]) * cosLat * s, H - pad - (q[1] - BOUNDS[0]) * s]; }
  ctx.clearRect(0, 0, W, H);
  var full = {};
  PLACES.forEach(function(p, j){ var seats = plan.use[j] ? plan.use[j][1] : 0; full[j] = seats ? loadOf(plan, p.id, k, year) / seats : 0; });
  UNITS.forEach(function(u, i){
    var j = plan.assign[k][i];
    ctx.fillStyle = j >= 0 && u.d[k] > 0 ? color(full[j]) : 'rgba(150,150,150,.3)';
    ctx.beginPath();
    outerRings(u.shape).forEach(function(ring){ ring.forEach(function(q, n){ var c = px(q); if (n){ ctx.lineTo(c[0], c[1]); } else { ctx.moveTo(c[0], c[1]); } }); });
    ctx.fill();
  });
  if (v.result){
    v.result.actions.forEach(function(a){
      var c = px([PLACES[placeAt[a.id]].at[1], PLACES[placeAt[a.id]].at[0]]);
      ctx.fillStyle = {close:'#333', convert:'#7b3294', add:'#1f5f8b', new:'#00875a'}[a.type];
      ctx.beginPath(); ctx.arc(c[0], c[1], 6, 0, 7); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
    });
  }
  var count = {};
  if (v.result){ v.result.actions.forEach(function(a){ count[a.type] = (count[a.type] || 0) + 1; }); }
  var rows = [
    ['Cost a year, standard prices', money(plan.standard.total)],
    ['Temporary-classroom student-years', fmt(plan.portableYears)],
    ['Students who change school', fmt(plan.moved || 0)],
    ['Schools open', plan.schools],
    ['Split feeders, elementary / middle', plan.splits[0] + ' / ' + plan.splits[1]],
    ['Average trip', plan.totals[y(year)].km.toFixed(1) + ' km'],
    ['Closures / level changes', (count.close || 0) + ' / ' + (count.convert || 0)],
    ['Added seats / new schools', (count.add || 0) + ' / ' + (count.new || 0)]
  ];
  tile.querySelector('.stats').innerHTML = '<table>' + rows.map(function(x){ return '<tr><td>' + x[0] + '</td><td>' + x[1] + '</td></tr>'; }).join('') + '</table>';
}

$('grid').addEventListener('click', function(ev){
  var tile = ev.target.closest('.tile');
  if (!tile){ return; }
  choose(tile.dataset.key);
  setView('map');
});

// --- Controls ---------------------------------------------------------------------

$('pick').innerHTML = SHOWN.map(function(p){ return '<option value="' + p.key + '" title="' + esc(p.note) + '">' + esc(p.label) + '</option>'; }).join('');
$('pick').addEventListener('change', function(){ choose(this.value); });
$('levels').addEventListener('click', function(ev){ if (ev.target.dataset.level){ setLevel(+ev.target.dataset.level); } });
$('today').addEventListener('change', function(){ state.today = this.checked; refresh(); });
$('moves').addEventListener('change', function(){ state.moves = this.checked; refresh(); });
$('nums').addEventListener('change', function(){ state.nums = this.checked; drawMap(); });
['dip', 'pov'].forEach(function(k){ $(k).addEventListener('change', function(){ state[k] = this.checked; drawFlags(); }); });
document.querySelector('[role=group][aria-label=View]').addEventListener('click', function(ev){ if (ev.target.dataset.view){ setView(ev.target.dataset.view); } });

function setLevel(k){ state.level = k; clearZone(); refresh(); }
function setView(name){
  $('grid').hidden = name !== 'grid';
  $('map').style.visibility = name === 'grid' ? 'hidden' : '';
  document.querySelectorAll('[data-view]').forEach(function(b){ b.setAttribute('aria-pressed', b.dataset.view === name); });
  refresh();
  if (name === 'map'){ map.invalidateSize(); }
}

$('knobs').innerHTML = KNOBS.map(function(n){
  return '<label class="knob">' + n.name + ' <b id="v-' + n.k + '">1&times;</b><input type="range" min="0" max="4" step="0.25" value="1" data-k="' + n.k + '"><small>' + n.unit + '</small></label>';
}).join('');
$('knobs').addEventListener('input', function(ev){ $('v-' + ev.target.dataset.k).innerHTML = (+ev.target.value).toFixed(2).replace(/\.?0+$/, '') + '&times;'; });
$('allow').innerHTML = ALLOW.map(function(a){ return '<label><input type="checkbox" data-a="' + a.k + '" checked> ' + a.name + '</label>'; }).join('');

// Picking a plan shows its settings on the sliders and switches, so changing
// them and solving starts from that plan. "My plan" keeps what is there.
function choose(key){
  var p = PRESETS.filter(function(x){ return x.key === key; })[0];
  state.pick = key;
  if (key !== 'mine'){
    var knobs = (p.s && p.s.knobs) || {}, allow = (p.s && p.s.allow) || {};   // Today: nothing allowed
    document.querySelectorAll('#knobs input').forEach(function(input){
      input.value = knobs[input.dataset.k] == null ? 1 : knobs[input.dataset.k];
      input.dispatchEvent(new Event('input', {bubbles:true}));
    });
    ALLOW.forEach(function(a){ document.querySelector('[data-a="' + a.k + '"]').checked = !!allow[a.k]; });
  }
  refresh();
}

function mySettings(){
  var knobs = {}, allow = {};
  document.querySelectorAll('#knobs input').forEach(function(i){ knobs[i.dataset.k] = +i.value; });
  ALLOW.forEach(function(a){
    var on = document.querySelector('[data-a="' + a.k + '"]').checked;
    allow[a.k] = on;
    if (a.also){ allow[a.also] = on; }
  });
  return {scenario:$('scenario').value, committed:true, knobs:knobs, allow:allow};
}
$('run').addEventListener('click', function(){
  $('run').disabled = true;
  delete results.mine;
  state.pick = 'mine';
  $('status').textContent = 'Solving…';
  solve('mine', mySettings());
  refresh();
});
$('scenario').addEventListener('change', function(){ solveAll(); refresh(); });

// A link carries your settings: #trips=1.5&close=0&scenario=low
$('share').addEventListener('click', function(){
  var s = mySettings(), parts = ['scenario=' + s.scenario];
  Object.keys(s.knobs).forEach(function(k){ if (s.knobs[k] !== 1){ parts.push(k + '=' + s.knobs[k]); } });
  ALLOW.forEach(function(a){ if (!s.allow[a.k]){ parts.push(a.k + '=0'); } });
  // Inside the app, the link opens the app in planning mode
  var embedded = window.top !== window;
  if (embedded){ window.top.history.replaceState(null, '', '#plan&' + parts.join('&')); } else { location.hash = parts.join('&'); }
  navigator.clipboard.writeText(embedded ? window.top.location.href : location.href).then(function(){ $('status').textContent = 'Link copied.'; }, function(){ $('status').textContent = 'Link in the address bar.'; });
});
function readLink(){
  if (!location.hash){ return false; }
  location.hash.slice(1).split('&').forEach(function(pair){
    var kv = pair.split('='), input;
    if (kv[0] === 'scenario'){ $('scenario').value = kv[1]; return; }
    if ((input = document.querySelector('#knobs [data-k="' + kv[0] + '"]'))){ input.value = kv[1]; input.dispatchEvent(new Event('input', {bubbles:true})); }
    if ((input = document.querySelector('[data-a="' + kv[0] + '"]'))){ input.checked = kv[1] !== '0'; }
  });
  return true;
}

function about(open){ $('about').style.display = open ? 'flex' : 'none'; }
$('aboutBtn').addEventListener('click', function(){ about(true); });
$('closeAbout').addEventListener('click', function(){ about(false); });
$('about').addEventListener('click', function(ev){ if (ev.target === this){ about(false); } });
document.addEventListener('keydown', function(ev){ if (ev.key === 'Escape'){ about(false); } });

new MutationObserver(function(){
  $('infoBtn').textContent = identifying() ? 'Hide' : 'Show';
  if (!identifying()){ clearZone(); }   // minimized: names only, no outline
}).observe(document.body, {attributes:true, attributeFilter:['class']});
$('infoBtn').addEventListener('click', function(){ infoTab.click(); });

function refresh(){
  $('pick').value = state.pick;
  $('planNote').textContent = SHOWN.filter(function(p){ return p.key === state.pick; })[0].note;
  document.querySelectorAll('#levels button').forEach(function(b){ b.setAttribute('aria-pressed', +b.dataset.level === state.level); });
  $('verdict').innerHTML = verdict(state.pick);
  drawMap(); drawActions(); drawNumbers(); drawGrid(); drawFeeders();
}

// --- Feeder flexibility: what keeping classmates together costs ----------------

function drawFeeders(){
  var rows = FEEDER_STEPS.map(function(s){ return {w:s[1], r:results[s[0]]}; });
  if (rows.some(function(x){ return !x.r; })){ $('feeders').innerHTML = '<p class="note">Solving the five versions&hellip;</p>'; return; }
  var b = rows[0].r.base, loose = rows[0].r.plan, strict = rows[rows.length - 1].r.plan;
  $('feeders').innerHTML = '<p class="note">Reassign only, solved five times with feeder patterns valued from not at all to four times the default. Today ' + b.splits[0] + ' elementary and ' + b.splits[1] + ' middle schools split.</p>' +
    '<table class="ftab"><tr><th>Feeder weight</th><th>Split elem. / mid.</th><th>Temporary-classroom student-years</th><th>Students moved</th></tr>' +
    rows.map(function(x){ var p = x.r.plan; return '<tr><td>' + x.w + '&times;</td><td>' + p.splits[0] + ' / ' + p.splits[1] + '</td><td>' + fmt(p.portableYears) + '</td><td>' + fmt(p.moved) + '</td></tr>'; }).join('') +
    '</table><p class="note">Ignoring feeders frees the solver to fill every empty seat: ' + fmt(loose.portableYears) + ' student-years in temporary classrooms, but ' + loose.splits[0] + ' elementary schools split. Holding feeders strictly keeps classmates together (' + strict.splits[0] + ' split) at the price of ' + fmt(strict.portableYears) + ' student-years in temporary classrooms: whole feeder chains must move together, so seats in the next cluster stay out of reach.</p>';
}

// --- Explain this plan, at three reading levels -------------------------------

var STUDENTS = UNITS.reduce(function(s, u){ return s + u.d[0] + u.d[1] + u.d[2]; }, 0);
var ASHFORD = 113;

function facts(key){
  var r = results[key === 'today' ? 'reassign' : key];
  if (!r){ return null; }
  var b = r.base, p = key === 'today' ? r.base : r.plan, i = 0;   // 2031
  var count = {close:[], convert:[], add:[], new:[]};
  if (key !== 'today'){ r.actions.forEach(function(a){ count[a.type].push(a.name); }); }
  function over(x){ return x.totals[i].over[0] + x.totals[i].over[1] + x.totals[i].over[2]; }
  var ap = function(x){ return (x.loads[0][ASHFORD] || [0])[i]; };
  return {key:key, r:r, b:b, p:p, count:count, overBase:over(b), overPlan:over(p),
    movedShare:(p.moved || 0) / STUDENTS, kmBase:b.totals[i].km, kmPlan:p.totals[i].km,
    apBase:ap(b), apPlan:ap(p), name:PRESETS.filter(function(x){ return x.key === key; })[0].name};
}
function list(names){
  if (names.length <= 3){ return names.join(names.length === 2 ? ' and ' : ', '); }
  return names.slice(0, 3).join(', ') + ' and ' + (names.length - 3) + ' more';
}
function per100(x){ return Math.max(1, Math.round(x * 100)); }

var EXPLAIN = {
  6:function(f){
    if (f.key === 'today'){
      return ['Some schools have too many children. When a school is too full, some children learn in little trailers outside instead of a real classroom.',
        'Other schools have lots of empty chairs.',
        'If nothing changes, about ' + fmt(f.overBase) + ' children will not have a real classroom in 2031.'];
    }
    if (f.key === 'supt'){
      return ['This is the plan made by the people who run DeKalb\'s schools.',
        'It moves some of the lines that say which school each home goes to, in the north where schools are too full.',
        'It closes one school, turns another into a middle school, and gives a crowded school a second building.',
        fmt(f.overPlan) + ' children would still be over a school\'s room in 2031, instead of ' + fmt(f.overBase) + ' if nothing changed.'];
    }
    var out = ['Every home on the map belongs to one school. This plan moves some of the lines that say which school that is.',
      'Friends from the same elementary school mostly stay together when they go up to middle school and high school.',
      'Then the full schools get fewer children and the empty schools get more, so ' + (f.overPlan < 50 ? 'every child gets a real classroom instead of a trailer.' : 'far fewer children learn in trailers.'),
      'About ' + per100(f.movedShare) + ' children out of every 100 would go to a different school.'];
    if (f.count.close.length){ out.push(f.count.close.length + ' schools that are nearly empty would close, and their children would go to schools nearby.'); }
    if (f.count.convert.length){ out.push('Some school buildings would change to teach older or younger children.'); }
    if (f.count.new.length || f.count.add.length){ out.push('A few schools would get new classrooms.'); }
    if (!f.count.close.length && !f.count.convert.length && !f.count.new.length && !f.count.add.length){ out.push('Nobody has to build anything. It is like sharing out the chairs we already have.'); }
    return out;
  },
  12:function(f){
    var b = f.b.totals[0];
    var full = function(t){ return pct((t.students[0] + t.students[1] + t.students[2]) / (t.seats[0] + t.seats[1] + t.seats[2])); };
    if (f.key === 'today'){
      return ['DeKalb\'s schools have about ' + fmt(b.seats[0] + b.seats[1] + b.seats[2]) + ' seats for about ' + fmt(b.students[0] + b.students[1] + b.students[2]) + ' students in 2031, so they are ' + full(b) + ' full overall. The problem is that the empty seats and the students are in different places.',
        'If the zones stay as they are, about ' + fmt(f.overBase) + ' students will be over their school\'s capacity in 2031, mostly in the north. That means temporary classrooms.',
        'Ashford Park Elementary shows how this happens: about ' + fmt(f.apBase) + ' students would be zoned for a building with 480 seats, while schools a couple of miles away are three-quarters full.'];
    }
    if (f.key === 'supt'){
      return ['This is the district\'s own plan, the superintendent\'s recommendation of December 2026. It covers the six crowded northern clusters; zones elsewhere stay as they are. The planner does not change it, only prices it the same way as every other plan.',
        'It cuts the students over capacity in 2031 from ' + fmt(f.overBase) + ' to ' + fmt(f.overPlan) + ', and ' + fmt(f.p.moved) + ' students change school. Classmates stay together: ' + f.p.splits[0] + ' elementary and ' + f.p.splits[1] + ' middle schools send students to more than one next school (' + f.b.splits[0] + ' and ' + f.b.splits[1] + ' today).',
        'Ashford Park Elementary, 480 seats, goes from about ' + fmt(f.apBase) + ' students to ' + fmt(f.apPlan) + '.',
        'Building changes: Cary Reynolds closes, John Lewis becomes Cross Keys Middle, and Montgomery joins with the Nancy Creek building. The new Sequoyah High opens in 2029. Compare it with plan ' + NUMBER.reassign + ', which only moves zone lines.'];
    }
    var out = ['The planner gives every effect a price in dollars a year: trips, crowding, empty seats, running buildings, building new ones, and moving students. Then it searches for the plan with the lowest total.',
      'This plan ("' + f.name + '") cuts the students over capacity in 2031 from ' + fmt(f.overBase) + ' to ' + fmt(f.overPlan) + '. ' + fmt(f.p.moved) + ' students (' + per100(f.movedShare) + '%) change school to make that happen.',
      'The average trip to school goes from ' + f.kmBase.toFixed(1) + ' km to ' + f.kmPlan.toFixed(1) + ' km.',
      'Classmates mostly stay together when they move up: ' + f.p.splits[0] + ' elementary schools send their students to more than one middle school (' + f.b.splits[0] + ' do today), and ' + f.p.splits[1] + ' middle schools to more than one high school (' + f.b.splits[1] + ' today).'];
    if (f.apBase > 480){ out.push('Ashford Park Elementary, 480 seats, goes from about ' + fmt(f.apBase) + ' students to ' + fmt(f.apPlan) + '.'); }
    if (f.count.close.length){ out.push('It closes ' + f.count.close.length + ' schools: ' + list(f.count.close) + '. Each closed building saves about $1 million a year in staff and upkeep, but those neighborhoods lose their school.'); }
    if (f.count.convert.length){ out.push('It changes the level of ' + list(f.count.convert) + '.'); }
    if (f.count.add.length || f.count.new.length){ out.push('It builds ' + (f.count.add.length ? 'more seats at ' + list(f.count.add) : '') + (f.count.add.length && f.count.new.length ? ' and ' : '') + (f.count.new.length ? 'new schools at ' + list(f.count.new) : '') + '.'); }
    if (!f.count.close.length && !f.count.convert.length && !f.count.add.length && !f.count.new.length){ out.push('It builds nothing and closes nothing. Redrawing the zones is enough.'); }
    return out;
  },
  18:function(f){
    var pb = f.b.standard, pp = f.p.standard;   // one yardstick for every plan
    function diff(k){ var d = pp[k] - pb[k]; return (d < 0 ? 'saves ' : 'costs ') + money(Math.abs(d)); }
    if (f.key === 'today'){
      return ['Doing nothing is a plan too, and the planner prices it: ' + money(pb.total) + ' a year in this model, of which ' + money(pb.crowding) + ' is crowding and ' + money(pb.empty) + ' is empty seats beyond a 10% reserve.',
        'Across 2027 to 2046 it adds up to ' + fmt(f.b.portableYears) + ' student-years over capacity: students in temporary classrooms or crowded buildings. The shortage is regional. The district as a whole has spare seats.',
        'That is the Ashford Park lesson: the district\'s forecasts were close, but the zone was not redrawn while the gap grew for 15 years.'];
    }
    var out = ['Objective: minimize the yearly cost of trips, crowding, empty seats, running and repairing buildings, construction (over 30 years), disruption and split zones, with extra weight for poor areas. Against doing nothing, this plan ' + diff('total') + ' a year: crowding ' + diff('crowding') + ', trips ' + diff('trips') + ', running buildings ' + diff('running') + ', and disruption ' + diff('disruption') + '.',
      'Student-years over capacity, 2027-2046: ' + fmt(f.b.portableYears) + ' if nothing changes, ' + fmt(f.p.portableYears) + ' under this plan. Students who change school: ' + fmt(f.p.moved) + ' (' + per100(f.movedShare) + '%). Schools open: ' + f.p.schools + '.',
      'Feeder patterns are priced at $1,600 a year per student who moves up a level without most classmates. Schools sending at least 10% of their students to a second school: ' + f.p.splits[0] + ' elementary and ' + f.p.splits[1] + ' middle (today ' + f.b.splits[0] + ' and ' + f.b.splits[1] + '). With no feeder cost, rezoning splits 33 elementary schools; at four times the cost, crowding starts to come back. Feeders and crowding trade against each other.'];
    if (f.key === 'supt'){
      out.push('This plan was drawn by district staff, not by the solver: the planner prices it as drawn. Its zones cover the six Phase 1 clusters only, so crowding elsewhere is left as it is. Staff weighed things the planner cannot see, such as drive times, programs and neighborhoods.');
    } else if (f.key === 'reassign' || (!f.count.close.length && !f.count.add.length && !f.count.new.length)){
      out.push('The key result: with no construction and no closures, redrawing zones alone removes nearly all crowding under the ' + $('scenario').value + ' growth assumption. Level changes and swaps were allowed but never paid off, because nearby spare seats at the right level already exist. The real cost is disruption.');
    }
    if (f.count.close.length && f.key !== 'supt'){ out.push('Closures (' + f.count.close.length + ') follow from pricing a building at about $1 million a year plus repairs and fitness for teaching, against $600,000 a year of neighborhood loss and longer trips. If you value neighborhood schools more, raise "Disruption" and the closures fall away.'); }
    out.push('What you have to believe: the district\'s 2024 counts by planning unit, shared among census blocks by area and rescaled to October 2026, show where students live; ARC\'s tract forecasts are right about where growth goes; and the dollar weights reflect your values. Not modeled: walk zones, bus routes, programs and special education. Treat it as a way to see trade-offs, not as a finished plan.');
    return out;
  }
};

var age = 12;
function explainNow(){
  document.querySelectorAll('#ages button').forEach(function(b){ b.setAttribute('aria-pressed', +b.dataset.age === age); });
  var f = facts(state.pick);
  $('explained').innerHTML = f ? EXPLAIN[age](f).map(function(s){ return '<p>' + esc(s) + '</p>'; }).join('') : '<p>This plan is still being solved. Try again in a moment.</p>';
}
$('explainBtn').addEventListener('click', function(){ explainNow(); $('explain').style.display = 'flex'; });
$('ages').addEventListener('click', function(ev){ if (ev.target.dataset.age){ age = +ev.target.dataset.age; explainNow(); } });
$('closeExplain').addEventListener('click', function(){ $('explain').style.display = 'none'; });
$('explain').addEventListener('click', function(ev){ if (ev.target === this){ this.style.display = 'none'; } });
document.addEventListener('keydown', function(ev){ if (ev.key === 'Escape'){ $('explain').style.display = 'none'; } });

// For the tour (tour.js)
window.Planner = {
  pick:function(key){ choose(key); },
  level:setLevel,
  year:function(yr){ state.year = yr; refresh(); },
  view:setView,
  place:function(id){ var j = placeAt[id]; if (!identifying()){ infoTab.click(); } showPlace(j); map.setView(PLACES[j].at, 13); },
  ready:function(key){ return !!results[key]; },
  explain:function(a){ age = a || 12; explainNow(); $('explain').style.display = 'flex'; },
  closeExplain:function(){ $('explain').style.display = 'none'; }
};

// Back to "Today and history": the app page when embedded, else open it
document.querySelector('.modes [data-mode="today"]').addEventListener('click', function(){
  if (window.top !== window){ window.top.postMessage({mode:'today'}, location.origin); } else { location.href = '../'; }
});

$('detail').innerHTML = '<span class="lbl">' + (L.Browser.mobile ? 'Tap' : 'Point at') + ' an area or a school for its details. Minimize this panel to stop identifying.</span>';
var linked = readLink();
solveAll();
if (linked){ $('run').click(); refresh(); } else { choose(state.pick); }   // the sliders show the opening plan
})();
