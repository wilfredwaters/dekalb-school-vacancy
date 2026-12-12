// School buildings and zones for DeKalb County, solved together for 2031-2046.
// Runs in a Web Worker (planner.js) and in node (tools/test_solver.js).
//
//   settings ──► costs in dollars a year ──► search
//                                             │
//      buildings: keep, close, change level,  │  outer loop: try each change,
//      add seats, build on district land      │  keep the best, repeat
//                                             │
//      planning units ──► one school a level  │  inner loop: move units between
//                                             ▼  schools while it lowers the cost
//                                        plan + phases + reasons
//
// Every cost is in dollars a year, so the knobs trade like for like. Defaults are
// rough public-sector figures, stated in the planner's About panel; the knobs
// scale them.
(function(root){
'use strict';

var LEVELS = ['es', 'ms', 'hs'];
var NAME = {es:'elementary', ms:'middle', hs:'high'};
var DETOUR = 1.3;              // road distance per straight-line km
var NEAREST = 8;               // schools a planning unit may be assigned to
var HORIZON = [5, 5, 10];      // years each milestone stands for: 2027-31, 2032-36, 2037-46
var LIFE = 30, DISRUPTION_YEARS = 20; // years capital and one-off moves are spread over
var MAX_ROUNDS = 60;
var SCRAP_UNITS = 12, SCRAP_SHARE = 0.15; // a zone piece this small, beside its zone's main piece, is a scrap
var TRIES = 5;                 // changes of each kind tried fully each round, the most promising first
var SEARCH_PASSES = 3, FINAL_PASSES = 30; // inner-loop passes while searching, and at the end
var CLOSE_BELOW = 0.95;        // only schools under this share full are tried for closing
var NEAR_KM = 8;               // shortage this close to a building makes a change worth trying
var REACH_KM = 8;              // while searching, a building change only redraws zones this close to it

// Dollars a year, before the knobs
var BASE = {
  trip:1, tripKm:250,           // per student per km of the one-way trip: bus and family time
  crowd:1, crowdStudent:3000,   // per student over capacity: a seat in a temporary classroom
  crowdSteep:5,                 // ...rising with how far over: 20% over costs twice as much a student
  empty:1, emptySeat:600,       // per empty seat beyond the spare share: heat, light, upkeep
  spare:0.1,                    // share of seats kept free for growth and programs
  tightStudent:2000,             // per student using that spare share: no room for programs or growth
  site:1, siteYear:1000000,     // per open school: office, custodians, grounds
  repairSeat:3000,              // per seat at a facility condition score of 0 (scaled by 1 - FCA)
  adequacySeat:2000,            // per seat at an educational adequacy score of 0 (scaled by 1 - ESA)
  build:1, newSeat:{es:60000, ms:70000, hs:80000}, addSeat:45000, convertSeat:20000,
  stable:1, moveStudent:1000,   // one-off, per student who changes school
  closeSchool:600000,           // per year, per closure: a neighborhood loses its school
  feeder:1, feederStudent:1600, // per student a year who moves up a level without most of their classmates
  whole:1, splitEdge:3000,      // per year, per pair of neighboring units sent to different schools: zones in one piece
  equity:1, poorTrip:0.5,       // extra weight on trips from poor areas
  closePoor:500000              // per year, closing a school that mostly serves poor areas
};

// Seats a building gives at another level, as a share of today's. Middle schools
// need about the space of elementary (John Lewis ES, 984 seats, plans 1,080 as a
// middle school); high schools need labs, gyms and fields.
var CONVERT = {
  es:{ms:1.0, hs:0.8}, ms:{es:0.95, hs:0.85}, hs:{es:0.9, ms:1.0}
};
var ADDITIONS = [0.25, 0.5];   // share of today's seats a building may grow by
var NEW_SIZE = {es:750, ms:1100, hs:1600};

// County-wide school-age share of residents, against 2026, by scenario. DCSD's
// students per resident fell about 2.1% a year from 2016 to 2026.
var DECLINE = 0.021;
function trend(scenario, year){
  var f = 1;
  for (var y = 2027; y <= year; y++){
    var r = scenario === 'low' ? (y <= 2036 ? DECLINE : DECLINE / 2)
          : scenario === 'central' ? Math.max(0, DECLINE * (2036 - y) / 10) : 0;
    f *= 1 - r;
  }
  return f;
}

function km(a, b){
  var r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
  var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 12742 * Math.asin(Math.sqrt(h)) * DETOUR;
}

// --- The model -------------------------------------------------------------

// Static data, built once per worker
function Model(data){
  var m = this;
  // Units with no students stay in: they keep zones whole
  m.units = data.UNITS;
  m.supt = data.SUPT || {};
  m.years = data.YEARS.slice(1);
  m.places = data.BUILDINGS.map(function(b){ return Object.assign({kind:'building'}, b); })
    .concat(data.SITES.map(function(s){ return Object.assign({kind:'site', l:null, zoned:1, cap:0, enr:0, fca:1, esa:1, port:0}, s); }));
  m.index = {};
  m.places.forEach(function(p, i){ m.index[p.id] = i; });

  // Distance from every unit to every building and site
  var P = m.places.length;
  m.dist = new Float32Array(m.units.length * P);
  m.units.forEach(function(u, i){ m.places.forEach(function(p, j){ m.dist[i * P + j] = km(u.at, p.at); }); });

  // Neighboring units, by index
  var at = {}, next = m.units.map(function(){ return []; });
  m.units.forEach(function(u, i){ at[u.id] = i; });
  data.NEXT.forEach(function(e){
    if (e[0] in at && e[1] in at){ next[at[e[0]]].push(at[e[1]]); next[at[e[1]]].push(at[e[0]]); }
  });
  m.next = next.map(function(list){ return Int32Array.from(list); });

  // Units within reach of each place, for redrawing zones near a change
  m.within = m.places.map(function(p, j){
    var list = [];
    for (var i = 0; i < m.units.length; i++){ if (m.dist[i * P + j] <= REACH_KM){ list.push(i); } }
    return Int32Array.from(list);
  });

  // Places by distance from each unit, nearest first
  m.order = m.units.map(function(u, i){
    return Int16Array.from(m.places.map(function(p, j){ return j; }).sort(function(a, b){ return m.dist[i * P + a] - m.dist[i * P + b]; }));
  });

  // Each unit's school today, by level, as a place index (-1 if none)
  m.home = m.units.map(function(u){ return u.now.map(function(id){ return id in m.index ? m.index[id] : -1; }); });

  // Share of each school's 2026 students who live in poor areas
  m.poorShare = {};
  var all = {}, poor = {};
  m.units.forEach(function(u, i){
    m.home[i].forEach(function(p, k){
      if (p < 0){ return; }
      all[p] = (all[p] || 0) + u.d[k];
      poor[p] = (poor[p] || 0) + (u.poor ? u.d[k] : 0);
    });
  });
  Object.keys(all).forEach(function(p){ m.poorShare[p] = poor[p] / all[p]; });
}

// Settings: knobs, allowed changes, scenario. Turns them into costs and demand.
function prepare(m, s){
  var c = {};
  Object.keys(BASE).forEach(function(k){ c[k] = BASE[k]; });
  var w = s.knobs || {};
  c.tripKm *= w.trips == null ? 1 : w.trips;
  c.crowdStudent *= w.crowding == null ? 1 : w.crowding;
  c.emptySeat *= w.empty == null ? 1 : w.empty;
  c.siteYear *= w.running == null ? 1 : w.running;
  c.repairSeat *= w.running == null ? 1 : w.running;
  var build = w.building == null ? 1 : w.building;
  c.newSeat = {es:BASE.newSeat.es * build, ms:BASE.newSeat.ms * build, hs:BASE.newSeat.hs * build};
  c.addSeat *= build; c.convertSeat *= build;
  c.moveStudent *= w.stability == null ? 1 : w.stability;
  c.splitEdge *= w.whole == null ? 1 : w.whole;
  c.feederStudent *= w.feeder == null ? 1 : w.feeder;
  c.closeSchool *= w.stability == null ? 1 : w.stability;
  c.adequacySeat *= w.running == null ? 1 : w.running;
  if (w.spare != null){ c.spare = w.spare; }
  var eq = w.equity == null ? 1 : w.equity;
  c.poorTrip *= eq; c.closePoor *= eq;

  // Students by unit, level and milestone
  var f = m.years.map(function(y){ return trend(s.scenario || 'central', y); });
  var demand = m.units.map(function(u){
    return u.d.map(function(d){ return u.g.map(function(g, k){ return d * g * f[k]; }); });
  });
  return {cost:c, demand:demand, f:f, allow:s.allow || {}, committed:s.committed !== false, years:m.years};
}

// --- Plans -----------------------------------------------------------------

// A plan: what each place is used for, its seats, and each unit's school by level
function startPlan(m, ctx, baseline){
  var plan = {use:[], cap:[], action:[], assign:[[], [], []]};
  m.places.forEach(function(p, j){
    var committed = ctx.committed && !baseline && p.year;
    var exists = p.kind === 'building' && (p.id < 9000 || committed);
    plan.use[j] = exists ? p.l : null;
    plan.cap[j] = exists ? (committed || !p.capNow ? p.cap : p.capNow) : 0;
    plan.action[j] = null;
  });
  m.units.forEach(function(u, i){
    LEVELS.forEach(function(lv, k){ plan.assign[k][i] = m.home[i][k]; });
  });
  return plan;
}

function copy(plan){
  return {use:plan.use.slice(), cap:plan.cap.slice(), action:plan.action.slice(),
    assign:plan.assign.map(function(a){ return a.slice(); })};
}

// Zoned places open for a level
function openFor(m, plan, k){
  var lv = LEVELS[k], out = [];
  plan.use.forEach(function(u, j){ if (u === lv && m.places[j].zoned){ out.push(j); } });
  return out;
}

// Cost a year of one school at one milestone, as [crowding, empty seats]:
//
//   0% ── empty seats cost ── 90% ── tight ── 100% ── temporary classrooms, steeper ──►
function seatCost(c, cap, load){
  var target = cap * (1 - c.spare);
  if (load <= target){ return [0, c.empty * c.emptySeat * (target - load)]; }
  var tight = c.crowd * c.tightStudent * (Math.min(load, cap) - target);
  var over = Math.max(0, load - cap);
  return [tight + c.crowd * c.crowdStudent * over * (1 + c.crowdSteep * over / Math.max(cap, 1)), 0];
}

// Cost a year of one school holding these loads, one per milestone
function schoolCost(ctx, cap, load){
  var total = 0;
  for (var k = 0; k < load.length; k++){
    var s = seatCost(ctx.cost, cap, load[k]);
    total += HORIZON[k] / 20 * (s[0] + s[1]);
  }
  return total;
}

// Trip and disruption cost a year of one unit at one school
function unitCost(m, ctx, i, k, j){
  var c = ctx.cost, d = ctx.demand[i][k], P = m.places.length, total = 0;
  var weight = c.trip * c.tripKm * m.dist[i * P + j] * (1 + (m.units[i].poor ? c.poorTrip : 0));
  for (var y = 0; y < d.length; y++){ total += HORIZON[y] / 20 * d[y] * weight; }
  if (j !== m.home[i][k]){ total += c.stable * c.moveStudent * m.units[i].d[k] / DISRUPTION_YEARS; }
  return total + feeder(ctx, i, k, j);
}

// Feeder patterns: each elementary school should send its students on to one
// middle school, and each middle school to one high school.
//
//   elementary A ──► middle M ──► high H      whole: classmates move up together
//   elementary B ─┬► middle M
//                 └► middle N                 split: B's students part at 6th grade
//
// A school's feeder is where most of its students go next. A unit sent anywhere
// else pays, per student making that move.
function feederTargets(m, ctx, plan){
  return [[0, 1], [1, 2]].map(function(pair){
    var count = {}, best = {};
    for (var i = 0; i < m.units.length; i++){
      var a = plan.assign[pair[0]][i], b = plan.assign[pair[1]][i], n = moving(ctx, i, pair[1]);
      if (a < 0 || b < 0 || !n){ continue; }
      var row = count[a] || (count[a] = {});
      row[b] = (row[b] || 0) + n;
    }
    Object.keys(count).forEach(function(a){
      var top = -1;
      Object.keys(count[a]).forEach(function(b){ if (top < 0 || count[a][b] > count[a][top]){ top = +b; } });
      best[a] = top;
    });
    return best;
  });
}

// Students a year in a unit at a level, averaged over the milestones
function moving(ctx, i, k){
  var d = ctx.demand[i][k], n = 0;
  for (var y = 0; y < d.length; y++){ n += HORIZON[y] / 20 * d[y]; }
  return n;
}

function feeder(ctx, i, k, j){
  var plan = ctx.cur, t = ctx.targets;
  if (!plan || !t){ return 0; }
  var c = ctx.cost, w = c.feeder * c.feederStudent, a = plan.assign, total = 0, up;
  if (k === 0){ up = t[0][j]; if (up != null && a[1][i] >= 0 && a[1][i] !== up){ total += w * moving(ctx, i, 1); } }
  if (k === 1){
    up = t[0][a[0][i]]; if (up != null && j !== up){ total += w * moving(ctx, i, 1); }
    up = t[1][j]; if (up != null && a[2][i] >= 0 && a[2][i] !== up){ total += w * moving(ctx, i, 2); }
  }
  if (k === 2){ up = t[1][a[1][i]]; if (up != null && j !== up){ total += w * moving(ctx, i, 2); } }
  return total;
}

// Neighbors of a unit that would go to a different school; each split edge counts
// once for each side, so the move delta sees its full cost
function split(m, ctx, plan, i, k, j){
  var n = 0, a = plan.assign[k], next = m.next[i];
  for (var x = 0; x < next.length; x++){ if (a[next[x]] >= 0 && a[next[x]] !== j){ n++; } }
  return 2 * ctx.cost.whole * ctx.cost.splitEdge * n;
}

// Does unit i touch a unit already at school j? Units join only a zone they border,
// so zones grow outward as whole shapes instead of leaving scraps.
function borders(m, assign, i, j){
  var next = m.next[i];
  for (var x = 0; x < next.length; x++){ if (assign[next[x]] === j){ return true; } }
  return false;
}

// Inner loop for one level: every unit goes to its school, or the nearest open
// one if its school closed, then units move one at a time while that lowers the
// total. With `around` (places just changed) and the parent plan's loads, only
// units within reach of those places are reconsidered: a fast estimate while
// searching. Without it, every unit is.
function assignLevel(m, ctx, plan, k, around){
  var lv = LEVELS[k], P = m.places.length, units = m.units.length, assign = plan.assign[k];
  var isOpen = new Uint8Array(P);
  for (var j = 0; j < P; j++){ if (plan.use[j] === lv && m.places[j].zoned){ isOpen[j] = 1; } }

  function nearest(i, out){
    out.length = 0;
    var order = m.order[i];
    for (var o = 0; o < order.length && out.length < NEAREST; o++){ if (isOpen[order[o]]){ out.push(order[o]); } }
    return out;
  }

  // Loads: rebuilt in full, or carried over from the parent and patched
  var loads = {}, parent = around && plan.loads && plan.loads[k];
  if (parent){ Object.keys(parent).forEach(function(s){ if (isOpen[s]){ loads[s] = parent[s].slice(); } }); }
  for (j = 0; j < P; j++){ if (isOpen[j] && !loads[j]){ loads[j] = [0, 0, 0]; } }

  var near = [], d, y, i;
  for (i = 0; i < units; i++){
    var was = assign[i];
    if (parent && isOpen[was]){ continue; }   // unchanged and still open: its load is already counted
    var to = isOpen[was] ? was : nearest(i, near)[0];
    assign[i] = to;
    d = ctx.demand[i][k];
    for (y = 0; y < 3; y++){ loads[to][y] += d[y]; }
  }

  // Units to reconsider
  var list;
  if (parent){
    var mark = new Uint8Array(units);
    around.forEach(function(p){ var w = m.within[p]; for (var x = 0; x < w.length; x++){ mark[w[x]] = 1; } });
    list = [];
    for (i = 0; i < units; i++){ if (mark[i]){ list.push(i); } }
  } else {
    list = new Int32Array(units);
    for (i = 0; i < units; i++){ list[i] = i; }
  }

  ctx.cur = plan;
  ctx.targets = feederTargets(m, ctx, plan);

  var moved = true, pass = 0, add = [0, 0, 0], sub = [0, 0, 0];
  while (moved && !plan.frozen && pass++ < (ctx.passes || FINAL_PASSES)){
    moved = false;
    for (var x = 0; x < list.length; x++){
      i = list[x];
      d = ctx.demand[i][k];
      var from = assign[i];
      if (from < 0){ continue; }
      for (y = 0; y < 3; y++){ sub[y] = loads[from][y] - d[y]; }
      var leave = schoolCost(ctx, plan.cap[from], sub) - schoolCost(ctx, plan.cap[from], loads[from]) - unitCost(m, ctx, i, k, from) - split(m, ctx, plan, i, k, from);
      var best = from, gain = 1e-6, options = nearest(i, near);
      for (var o = 0; o < options.length; o++){
        var cand = options[o];
        if (cand === from || (ctx.contiguous && !borders(m, assign, i, cand))){ continue; }   // once tidied, zones grow from their edges
        for (y = 0; y < 3; y++){ add[y] = loads[cand][y] + d[y]; }
        var change = leave + schoolCost(ctx, plan.cap[cand], add) - schoolCost(ctx, plan.cap[cand], loads[cand]) + unitCost(m, ctx, i, k, cand) + split(m, ctx, plan, i, k, cand);
        if (-change > gain){ gain = -change; best = cand; }
      }
      if (best !== from){
        for (y = 0; y < 3; y++){ loads[from][y] -= d[y]; loads[best][y] += d[y]; }
        assign[i] = best;
        moved = true;
      }
    }
  }
  return loads;
}

// Everything a plan costs a year, by part
function score(m, ctx, plan, loads){
  var c = ctx.cost, parts = {trips:0, crowding:0, empty:0, running:0, building:0, disruption:0, equity:0, edges:0, feeder:0};
  ctx.cur = plan;
  ctx.targets = feederTargets(m, ctx, plan);
  for (var i = 0; i < m.units.length; i++){
    for (var k = 1; k < 3; k++){ if (plan.assign[k][i] >= 0){ parts.feeder += feeder(ctx, i, k, plan.assign[k][i]); } }
  }
  LEVELS.forEach(function(lv, k){
    Object.keys(loads[k]).forEach(function(j){
      var cap = plan.cap[j], load = loads[k][j];
      for (var y = 0; y < 3; y++){
        var s = seatCost(c, cap, load[y]);
        parts.crowding += HORIZON[y] / 20 * s[0];
        parts.empty += HORIZON[y] / 20 * s[1];
      }
    });
    m.units.forEach(function(u, i){
      var j = plan.assign[k][i];
      if (j < 0){ return; }
      var d = ctx.demand[i][k], P = m.places.length;
      for (var y = 0; y < 3; y++){
        var trip = HORIZON[y] / 20 * d[y] * c.trip * c.tripKm * m.dist[i * P + j];
        parts.trips += trip;
        if (u.poor){ parts.equity += trip * c.poorTrip; }
      }
      if (j !== m.home[i][k]){ parts.disruption += c.stable * c.moveStudent * u.d[k] / DISRUPTION_YEARS; }
      m.next[i].forEach(function(o){ if (o > i && plan.assign[k][o] >= 0 && plan.assign[k][o] !== j){ parts.edges = (parts.edges || 0) + c.whole * c.splitEdge; } });
    });
  });
  plan.use.forEach(function(use, j){
    var p = m.places[j], a = plan.action[j];
    // A converted or new building is renovated: condition and adequacy near new
    var fresh = a && (a.type === 'convert' || a.type === 'new');
    if (use){ parts.running += c.site * (c.siteYear + plan.cap[j] * (c.repairSeat * (1 - (fresh ? 0.95 : p.fca)) + c.adequacySeat * (1 - (fresh ? 0.95 : p.esa)))); }
    if (!a){ return; }
    if (a.type === 'new'){ parts.building += c.build * c.newSeat[use] * plan.cap[j] / LIFE; }
    if (a.type === 'add'){ parts.building += c.build * c.addSeat * a.seats / LIFE; }
    if (a.type === 'convert'){ parts.building += c.build * c.convertSeat * plan.cap[j] / LIFE; }
    if (a.type === 'close'){ parts.disruption += c.stable * c.closeSchool; }
    if (a.type === 'close' && m.poorShare[j] > 0.5){ parts.equity += c.closePoor; }
  });
  parts.total = Object.keys(parts).reduce(function(s, k){ return s + parts[k]; }, 0);
  return parts;
}

function evaluate(m, ctx, plan, levels, around){
  plan.loads = plan.loads || [];
  (levels || [0, 1, 2]).forEach(function(k){ plan.loads[k] = assignLevel(m, ctx, plan, k, around); });
  plan.parts = score(m, ctx, plan, plan.loads);
  return plan.parts.total;
}

// --- Outer loop: changes to buildings ----------------------------------------

// Students over capacity near a place, at a level, at the last milestone
function shortageNear(m, plan, j, k){
  var total = 0;
  Object.keys(plan.loads[k]).forEach(function(s){
    if (km(m.places[j].at, m.places[s].at) > NEAR_KM){ return; }
    total += Math.max(0, plan.loads[k][s][2] - plan.cap[s]);
  });
  return total;
}

// Changes worth trying, each with a rough value, so only the best few are solved
function candidates(m, ctx, plan){
  var out = [], a = ctx.allow, c = ctx.cost;
  var short = [{}, {}, {}];   // shortage near each place, by level, worked out once
  function shortage(j, t){ return j in short[t] ? short[t][j] : (short[t][j] = shortageNear(m, plan, j, t)); }

  m.places.forEach(function(p, j){
    var use = plan.use[j];
    if (p.kind === 'building' && !p.zoned){ return; }   // magnets and theme schools stay as they are
    var k = LEVELS.indexOf(use), load = use && plan.loads[k][j];
    var peak = load ? Math.max(load[0], load[1], load[2]) : 0, full = load ? peak / plan.cap[j] : 0;

    if (use && a.close && full < CLOSE_BELOW){
      out.push({type:'close', j:j, value:c.siteYear + plan.cap[j] * c.repairSeat * (1 - p.fca) - peak * 2 * c.tripKm});
    }
    if (use && a.convert && !plan.action[j]){
      LEVELS.forEach(function(to, t){
        var gain = Math.min(shortage(j, t), plan.cap[j] * CONVERT[use][to]);
        if (to !== use && gain > 0.3 * plan.cap[j]){ out.push({type:'convert', j:j, to:to, value:gain * c.crowdStudent - peak * 2 * c.tripKm}); }
      });
    }
    if (use && a.swap && !plan.action[j]){
      // Trade levels with a nearby building of another level: the bigger one takes the level that is short
      m.places.forEach(function(q, i){
        var other = plan.use[i];
        if (i <= j || !other || other === use || !q.zoned || q.kind !== 'building' || plan.action[i] || km(p.at, q.at) > NEAR_KM){ return; }
        var t = LEVELS.indexOf(other), need = shortage(j, t) + shortage(i, k);
        if (need > 0.2 * Math.min(plan.cap[i], plan.cap[j])){ out.push({type:'swap', j:j, i:i, value:need * c.crowdStudent}); }
      });
    }
    if (use && a.add && !plan.action[j] && full > 1){
      ADDITIONS.forEach(function(s){
        var seats = Math.round(p.cap * s / 24) * 24;
        out.push({type:'add', j:j, seats:seats, value:Math.min(seats, peak - plan.cap[j]) * c.crowdStudent - seats * c.addSeat / LIFE});
      });
    }
    if (p.kind === 'site' && !use && a.build){
      p.can.forEach(function(lv){
        var t = LEVELS.indexOf(lv), gain = Math.min(shortage(j, t), NEW_SIZE[lv]);
        if (gain > 0.4 * NEW_SIZE[lv]){ out.push({type:'new', j:j, to:lv, value:gain * c.crowdStudent - NEW_SIZE[lv] * c.newSeat[lv] / LIFE}); }
      });
    }
  });
  // The best few of each kind: closures look valuable on paper (a building's
  // running cost), and ranked together they crowded out building and adding seats
  var kinds = {};
  out.sort(function(x, y){ return y.value - x.value; }).forEach(function(c){ (kinds[c.type] = kinds[c.type] || []).push(c); });
  return [].concat.apply([], Object.keys(kinds).map(function(k){ return kinds[k].slice(0, TRIES); }));
}

function apply(m, plan, move){
  var next = copy(plan), j = move.j, p = m.places[j], from = plan.use[j];
  if (move.type === 'close'){ next.use[j] = null; next.cap[j] = 0; next.action[j] = {type:'close', from:from}; }
  if (move.type === 'convert'){ next.use[j] = move.to; next.cap[j] = Math.round(plan.cap[j] * CONVERT[from][move.to] / 24) * 24; next.action[j] = {type:'convert', from:from, to:move.to}; }
  if (move.type === 'add'){ next.cap[j] = plan.cap[j] + move.seats; next.action[j] = {type:'add', seats:move.seats}; }
  if (move.type === 'new'){ next.use[j] = move.to; next.cap[j] = NEW_SIZE[move.to]; next.action[j] = {type:'new', to:move.to}; }
  var changed = [from, next.use[j]];
  if (move.type === 'swap'){
    // Each building takes the other's level, with seats for that level
    var i = move.i, other = plan.use[i];
    next.use[j] = other; next.cap[j] = Math.round(plan.cap[j] * CONVERT[from][other] / 24) * 24; next.action[j] = {type:'convert', from:from, to:other, swap:m.places[i].id};
    next.use[i] = from; next.cap[i] = Math.round(plan.cap[i] * CONVERT[other][from] / 24) * 24; next.action[i] = {type:'convert', from:other, to:from, swap:p.id};
    changed = [from, other];
  }
  next.loads = plan.loads.slice();
  var levels = changed.filter(Boolean).map(function(lv){ return LEVELS.indexOf(lv); });
  return {plan:next, levels:levels.filter(function(k, i){ return levels.indexOf(k) === i; }), around:move.type === 'swap' ? [j, move.i] : [j]};
}

// Greedy: try every change worth trying, keep the best, repeat until none helps
function solve(m, settings, progress){
  var ctx = prepare(m, settings);
  var base = startPlan(m, ctx, true);
  base.frozen = true;      // the baseline keeps today's zones
  evaluate(m, ctx, base);

  if (settings.fixed){ return price(m, ctx, base, settings); }

  var plan = settings.from ? restore(m, settings.from) : startPlan(m, ctx, false);
  ctx.passes = FINAL_PASSES;
  evaluate(m, ctx, plan);
  ctx.passes = SEARCH_PASSES;
  var round = 0;
  while (round++ < MAX_ROUNDS){
    var best = null;
    candidates(m, ctx, plan).forEach(function(move){
      var next = apply(m, plan, move);
      evaluate(m, ctx, next.plan, next.levels, next.around);
      if (next.plan.parts.total < (best ? best.parts.total : plan.parts.total) - 1){ best = next.plan; }
    });
    if (!best){ break; }
    plan = best;
    if (progress){ progress(round, plan.parts.total); }
  }
  ctx.passes = FINAL_PASSES;
  evaluate(m, ctx, plan);  // a last full pass over every level

  // Clean shapes: clear the scraps, solve again with zones growing only from
  // their edges, clear again
  tidy(m, ctx, plan);
  ctx.contiguous = true;
  evaluate(m, ctx, plan);
  tidy(m, ctx, plan);
  ctx.contiguous = false;
  // One yardstick for every plan: priced again at the default weights, so plans
  // solved with different sliders, and doing nothing, compare like for like
  var standard = prepare(m, {scenario:settings.scenario, committed:settings.committed, allow:{}, knobs:{}});
  base.standard = score(m, standard, base, base.loads);
  plan.standard = score(m, standard, plan, plan.loads);
  return report(m, ctx, base, plan);
}

// --- Report ----------------------------------------------------------------

function totals(m, ctx, plan){
  var out = m.years.map(function(){ return {students:[0, 0, 0], seats:[0, 0, 0], over:[0, 0, 0], km:0, n:0}; });
  LEVELS.forEach(function(lv, k){
    Object.keys(plan.loads[k]).forEach(function(j){
      plan.loads[k][j].forEach(function(load, y){
        out[y].students[k] += load; out[y].seats[k] += plan.cap[j];
        out[y].over[k] += Math.max(0, load - plan.cap[j]);
      });
    });
    m.units.forEach(function(u, i){
      var j = plan.assign[k][i];
      if (j < 0){ return; }
      ctx.demand[i][k].forEach(function(d, y){ out[y].km += d * m.dist[i * m.places.length + j]; out[y].n += d; });
    });
  });
  return out.map(function(t, y){
    return {year:m.years[y], students:t.students.map(Math.round), seats:t.seats, over:t.over.map(Math.round), km:t.n ? t.km / t.n : 0};
  });
}

// Pieces each zone falls into; one per zone is whole
// Scraps: small pieces of a zone stranded away from its main piece. Each goes to
// the neighboring school it borders most, so every zone is one clean shape.
//
//   ┌───────────┐          ┌───────────┐
//   │ A   ┌─┐   │          │ A         │
//   │     │B│   │   ──►    │           │
//   │     └─┘   │          │           │
//   └───────────┘          └───────────┘
function tidy(m, ctx, plan){
  for (var k = 0; k < 3; k++){
    var a = plan.assign[k], loads = plan.loads[k], changed = true, guard = 0;
    while (changed && guard++ < 10){
      changed = false;
      componentsOf(m, a).forEach(function(byPlace){
        byPlace.forEach(function(group, n){
          if (n === 0){ return; }   // the main piece
          // A piece today's zone already has (across a lake or a highway) stays
          if (group.units.every(function(i){ return a[i] === m.home[i][k]; })){ return; }
          var load = [0, 0, 0], all = 0;
          group.units.forEach(function(i){ ctx.demand[i][k].forEach(function(d, y){ load[y] += d; }); });
          byPlace.forEach(function(g){ g.units.forEach(function(i){ all += m.units[i].d[k]; }); });
          if (group.units.length > SCRAP_UNITS && load[0] > SCRAP_SHARE * all){ return; }
          // To the neighbor it borders most that has seats for it
          var border = {};
          group.units.forEach(function(i){
            m.next[i].forEach(function(o){ if (a[o] >= 0 && a[o] !== a[i]){ border[a[o]] = (border[a[o]] || 0) + 1; } });
          });
          var from = a[group.units[0]];
          var to = Object.keys(border).sort(function(x, y){ return border[y] - border[x]; }).filter(function(j){
            return loads[j] && loads[j].every(function(l, y){ return l + load[y] <= plan.cap[j]; });
          })[0];
          if (to == null){ return; }
          group.units.forEach(function(i){ a[i] = +to; });
          for (var y = 0; y < 3; y++){ loads[from][y] -= load[y]; loads[to][y] += load[y]; }
          changed = true;
        });
      });
    }
  }
  // Count the loads again for the new zones, without moving anything
  var frozen = plan.frozen;
  plan.frozen = true;
  evaluate(m, ctx, plan);
  plan.frozen = frozen;
}

// Connected pieces of every zone, biggest first: one list of {units} per school
function componentsOf(m, a){
  var seen = new Uint8Array(m.units.length), by = {};
  for (var s = 0; s < a.length; s++){
    if (seen[s] || a[s] < 0){ continue; }
    var group = {units:[]}, stack = [s];
    seen[s] = 1;
    while (stack.length){
      var i = stack.pop();
      group.units.push(i);
      m.next[i].forEach(function(o){ if (!seen[o] && a[o] === a[i]){ seen[o] = 1; stack.push(o); } });
    }
    (by[a[s]] = by[a[s]] || []).push(group);
  }
  return Object.keys(by).map(function(j){ return by[j].sort(function(x, y){ return y.units.length - x.units.length; }); });
}

function pieces(m, plan){
  var out = [0, 0, 0];
  LEVELS.forEach(function(lv, k){
    var a = plan.assign[k], seen = new Uint8Array(m.units.length);
    for (var s = 0; s < a.length; s++){
      if (seen[s] || a[s] < 0){ continue; }
      out[k]++;
      var stack = [s]; seen[s] = 1;
      while (stack.length){
        var i = stack.pop();
        m.next[i].forEach(function(o){ if (!seen[o] && a[o] === a[i]){ seen[o] = 1; stack.push(o); } });
      }
    }
  });
  return out;
}

// Schools whose students go on to more than one school, each taking at least 10%
var SPLIT_SHARE = 0.1;
function splits(m, ctx, plan){
  return [[0, 1], [1, 2]].map(function(pair){
    var count = {};
    m.units.forEach(function(u, i){
      var a = plan.assign[pair[0]][i], b = plan.assign[pair[1]][i], n = moving(ctx, i, pair[1]);
      if (a < 0 || b < 0 || !n){ return; }
      (count[a] = count[a] || {})[b] = (count[a][b] || 0) + n;
    });
    return Object.keys(count).filter(function(a){
      var row = count[a], all = 0;
      Object.keys(row).forEach(function(b){ all += row[b]; });
      return Object.keys(row).filter(function(b){ return row[b] >= SPLIT_SHARE * all; }).length > 1;
    }).length;
  });
}

function moved(m, plan){
  var n = 0;
  m.units.forEach(function(u, i){ LEVELS.forEach(function(lv, k){ if (plan.assign[k][i] !== m.home[i][k] && plan.assign[k][i] >= 0){ n += u.d[k]; } }); });
  return Math.round(n);
}

// Student-years in temporary classrooms, 2027-2046
function portableYears(t){ return Math.round(t.reduce(function(s, y, i){ return s + HORIZON[i] * (y.over[0] + y.over[1] + y.over[2]); }, 0)); }

// Phases: boundary changes, conversions and closures into existing seats first;
// new buildings need about four years, so they and closures that rely on them
// come second; changes first needed by 2046 come last.
function phase(m, plan, j){
  var a = plan.action[j], p = m.places[j];
  if (a.type === 'new'){ return 2; }
  if (a.type === 'add'){
    var k = LEVELS.indexOf(plan.use[j]), load = plan.loads[k][j], cap = p.cap;
    return load[0] > cap ? 1 : load[1] > cap ? 2 : 3;
  }
  if (a.type === 'close'){
    var gets = receivers(m, plan, j);
    return gets.some(function(r){ return plan.action[r.j] && plan.action[r.j].type === 'new'; }) ? 2 : 1;
  }
  return 1;
}

// Where a place's students go under the plan
function receivers(m, plan, j){
  var k = LEVELS.indexOf(plan.action[j].from || plan.use[j]), to = {};
  if (k < 0){ return []; }
  m.units.forEach(function(u, i){
    if (m.home[i][k] !== j){ return; }
    var r = plan.assign[k][i];
    if (r >= 0){ to[r] = (to[r] || 0) + u.d[k]; }
  });
  return Object.keys(to).map(function(r){ return {j:+r, n:Math.round(to[r])}; }).sort(function(a, b){ return b.n - a.n; });
}

function why(m, plan, j){
  var a = plan.action[j], p = m.places[j], lv = plan.use[j], out = '';
  var k = LEVELS.indexOf(lv), load = k >= 0 && plan.loads[k][j];
  function full(x, cap){ return Math.round(x / cap * 100) + '%'; }
  function names(list){ return list.slice(0, 3).map(function(r){ return m.places[r.j].n + ' (' + r.n + ')'; }).join(', '); }

  if (a.type === 'close'){
    var gets = receivers(m, plan, j);
    out = p.n + ' (' + p.cap + ' seats' + (p.built ? ', built ' + p.built : '') + ', condition ' + Math.round(p.fca * 100) + '%) is ' + full(p.enr, p.cap) + ' full today. ' +
      'Its students move to ' + (names(gets) || 'nearby schools') + '. Closing it saves a building\'s running and repair costs.';
  }
  if (a.type === 'convert'){
    out = p.n + ' becomes a ' + NAME[a.to] + ' school with ' + plan.cap[j] + ' seats (from ' + p.cap + ' ' + NAME[a.from] + ' seats). ' +
      'By 2046 it serves ' + Math.round(load[2]) + ' ' + NAME[a.to] + ' students who would otherwise crowd nearby schools; its old students move to ' + (names(receivers(m, plan, j)) || 'nearby schools') + '.';
  }
  if (a.type === 'add'){
    out = p.n + ' gains ' + a.seats + ' permanent seats (' + p.cap + ' today' + (p.port ? ', with ' + p.port + ' portable classrooms' : '') + '). ' +
      'Its zone holds ' + Math.round(load[0]) + ' students in 2031 and ' + Math.round(load[2]) + ' in 2046, and moving them would mean longer trips than building here.';
  }
  if (a.type === 'new'){
    out = 'A new ' + NAME[a.to] + ' school for ' + plan.cap[j] + ' students on district land at ' + p.n + ' (' + p.acres + ' acres). ' +
      'It takes ' + Math.round(load[2]) + ' students by 2046 from crowded schools nearby.';
  }
  return out;
}

function report(m, ctx, base, plan){
  var actions = [];
  plan.action.forEach(function(a, j){
    if (!a){ return; }
    actions.push({id:m.places[j].id, name:m.places[j].n, type:a.type, from:a.from || null, to:a.to || plan.use[j], seats:a.seats || plan.cap[j],
      phase:plan.action[j].phase || phase(m, plan, j), why:plan.action[j].why || why(m, plan, j)});
  });
  actions.sort(function(a, b){ return a.phase - b.phase || a.type.localeCompare(b.type) || a.name.localeCompare(b.name); });

  function summary(p){
    var t = totals(m, ctx, p);
    return {parts:p.parts, standard:p.standard, totals:t, portableYears:portableYears(t), moved:moved(m, p), pieces:pieces(m, p), splits:splits(m, ctx, p),
      schools:p.use.filter(Boolean).length,
      use:m.places.map(function(x, j){ return p.use[j] ? [p.use[j], p.cap[j]] : null; }),
      action:p.action.slice(),
      assign:p.assign.map(function(a){ return Array.from(a); }),
      loads:p.loads.map(function(level){ var o = {}; Object.keys(level).forEach(function(j){ o[m.places[j].id] = level[j].map(Math.round); }); return o; })};
  }
  return {base:summary(base), plan:summary(plan), actions:actions, unitIds:m.units.map(function(u){ return u.id; }),
    placeIds:m.places.map(function(p){ return p.id; }), f:ctx.f};
}

// A plan drawn by someone else, such as the superintendent's recommendation:
// priced exactly as drawn, nothing solved. Its zones are each block's schools in
// the model's data (SUPT); its building changes come with the settings.
function price(m, ctx, base, settings){
  var plan = startPlan(m, ctx, false);
  settings.fixed.changes.forEach(function(c){
    var j = m.index[c.id];
    plan.use[j] = c.use; plan.cap[j] = c.cap;
    plan.action[j] = {type:c.type, from:c.from || null, to:c.use, seats:c.seats, phase:c.phase, why:c.why};
  });
  m.units.forEach(function(u, i){
    var s = m.supt[u.id];
    if (!s){ return; }
    s.forEach(function(id, k){ if (id != null && id in m.index){ plan.assign[k][i] = m.index[id]; } });
  });
  plan.frozen = true;
  evaluate(m, ctx, plan);
  var standard = prepare(m, {scenario:settings.scenario, committed:settings.committed, allow:{}, knobs:{}});
  base.standard = score(m, standard, base, base.loads);
  plan.standard = score(m, standard, plan, plan.loads);
  return report(m, ctx, base, plan);
}

// A plan from an earlier report, to build on (the second step of the ladder)
function restore(m, saved){
  return {use:saved.use.map(function(u){ return u ? u[0] : null; }), cap:saved.use.map(function(u){ return u ? u[1] : 0; }),
    action:saved.action.slice(), assign:saved.assign.map(function(a){ return a.slice(); })};
}

var api = {Model:Model, solve:solve, trend:trend, BASE:BASE, CONVERT:CONVERT, NEW_SIZE:NEW_SIZE, LEVELS:LEVELS};

if (typeof module !== 'undefined'){ module.exports = api; } else { root.Solver = api; }
})(this);
