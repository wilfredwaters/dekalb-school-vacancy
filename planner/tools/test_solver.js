// Run the solver in node on the built data: node tools/test_solver.js
const fs = require('fs');
const path = require('path');
const S = require('../solver.js');

const text = fs.readFileSync(path.join(__dirname, '../plan-data.js'), 'utf8');
const data = {};
text.split('\n').forEach(function(line){
  const m = line.match(/^var (\w+) = (.*);$/);
  if (m){ data[m[1]] = JSON.parse(m[2]); }
});

const settings = {scenario:'central', committed:true, allow:{close:true, convert:true, add:true, build:true}, knobs:{}};
let t0 = Date.now();
const model = new S.Model(data);
console.log('model', Date.now() - t0, 'ms', model.units.length, 'units', model.places.length, 'places');

t0 = Date.now();
const r = S.solve(model, settings, function(round, total){ process.stdout.write('round ' + round + ' ' + (total / 1e6).toFixed(1) + 'M  '); });
console.log('\nsolve', Date.now() - t0, 'ms');

function parts(p){ return Object.keys(p.parts).map(function(k){ return k + ' ' + (p.parts[k] / 1e6).toFixed(1); }).join(' | '); }
console.log('BASE', parts(r.base), '| portable student-years', r.base.portableYears, '| schools', r.base.schools);
console.log('PLAN', parts(r.plan), '| portable student-years', r.plan.portableYears, '| moved', r.plan.moved, '| schools', r.plan.schools);
[r.base, r.plan].forEach(function(t){
  t.totals.forEach(function(y){ console.log(y.year, 'students', y.students, 'seats', y.seats, 'over', y.over, 'km', y.km.toFixed(1)); });
});
console.log('county trend', r.f.map(function(x){ return x.toFixed(3); }));
r.actions.forEach(function(a){ console.log('P' + a.phase, a.type, a.name, (a.from || '') + '>' + a.to, a.seats, '\n   ' + a.why); });
