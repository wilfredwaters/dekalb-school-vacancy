// The superintendent's recommendation, priced like every other plan: node tools/supt.js
const fs = require('fs');
const path = require('path');
const S = require('../solver.js');
const data = {};
fs.readFileSync(path.join(__dirname, '../plan-data.js'), 'utf8').split('\n').forEach(function(line){
  const m = line.match(/^var (\w+) = (.*);$/);
  if (m){ data[m[1]] = JSON.parse(m[2]); }
});
const model = new S.Model(data);
const fixed = {changes:[
  {id:325, use:null, cap:0, type:'close', from:'es', phase:1},
  {id:140, use:'ms', cap:1080, type:'convert', from:'es', phase:1},
  {id:284, use:'es', cap:1056, type:'add', seats:456, phase:1}
]};
const r = S.solve(model, {scenario:'central', committed:true, fixed:fixed});
const q = S.solve(model, {scenario:'central', committed:true, allow:{convert:true, swap:true}, knobs:{}});
function show(label, x){
  console.log(label, '| $M standard', (x.plan.standard.total / 1e6).toFixed(1), '| temporary-classroom student-years', x.plan.portableYears, '| moved', x.plan.moved, '| splits', x.plan.splits, '| km', x.plan.totals[0].km.toFixed(2));
}
console.log('doing nothing | $M', (r.base.standard.total / 1e6).toFixed(1), '| temporary-classroom student-years', r.base.portableYears);
show('superintendent', r);
show('reassign only ', q);
['Ashford Park ES', 'Montgomery ES', 'Dunwoody HS', 'Lakeside HS', 'Chamblee HS', 'Sequoyah HS (new)', 'Cross Keys HS', 'Sequoyah MS', 'John Lewis ES', 'Dresden ES', 'Smoke Rise ES', 'Idlewood ES'].forEach(function(n){
  const b = data.BUILDINGS.find(function(x){ return x.n === n; });
  if (!b){ return; }
  const k = ['es', 'ms', 'hs'];
  const lvl = r.plan.use[model.index[b.id]] ? r.plan.use[model.index[b.id]][0] : b.l;
  const L = k.indexOf(lvl);
  console.log('  ', n, 'seats', r.plan.use[model.index[b.id]] ? r.plan.use[model.index[b.id]][1] : 0, '| 2031 supt', (r.plan.loads[L][b.id] || ['-'])[0], 'reassign', (q.plan.loads[L][b.id] || ['-'])[0], 'today zones', (r.base.loads[L][b.id] || ['-'])[0]);
});
r.actions.forEach(function(a){ console.log('  P' + a.phase, a.type, a.name, a.why); });
