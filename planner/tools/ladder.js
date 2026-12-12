// The ladder: reassign buildings only, then let the solver build on that.
const fs = require('fs');
const path = require('path');
const S = require('../solver.js');
const data = {};
fs.readFileSync(path.join(__dirname, '../plan-data.js'), 'utf8').split('\n').forEach(function(line){
  const m = line.match(/^var (\w+) = (.*);$/);
  if (m){ data[m[1]] = JSON.parse(m[2]); }
});
const model = new S.Model(data);

function run(label, settings){
  const t0 = Date.now(), r = S.solve(model, settings);
  const p = r.plan, b = r.base;
  console.log('\n== ' + label + ' (' + (Date.now() - t0) + ' ms)');
  console.log('total $M/yr', (b.parts.total / 1e6).toFixed(1), '->', (p.parts.total / 1e6).toFixed(1),
    '| temporary-classroom student-years', b.portableYears, '->', p.portableYears, '| moved', p.moved, '| pieces', b.pieces, '->', p.pieces, '| schools', p.schools,
    '| building $M/yr', (p.parts.building / 1e6).toFixed(1));
  p.totals.forEach(function(y){ console.log('  ', y.year, 'over', y.over, 'full', y.students.map(function(s, k){ return Math.round(s / y.seats[k] * 100) + '%'; }), 'km', y.km.toFixed(2)); });
  const n = {};
  r.actions.forEach(function(a){ n[a.type] = (n[a.type] || 0) + 1; });
  console.log('  actions', JSON.stringify(n));
  r.actions.slice(0, 14).forEach(function(a){ console.log('   P' + a.phase, a.type, a.name, (a.from || '') + '>' + (a.to || ''), a.seats); });
  return r;
}
const allow = {close:false, convert:true, swap:true, add:false, build:false};
const reassign = run('Reassign only', {scenario:'central', committed:true, allow:allow, knobs:{}});
run('Then build', {scenario:'central', committed:true, allow:{close:true, convert:true, swap:true, add:true, build:true}, knobs:{}, from:reassign.plan});
run('Everything at once', {scenario:'central', committed:true, allow:{close:true, convert:true, swap:true, add:true, build:true}, knobs:{}});
