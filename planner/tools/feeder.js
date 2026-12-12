// How the feeder weight trades against crowding and moves: node tools/feeder.js
const fs = require('fs');
const path = require('path');
const S = require('../solver.js');
const data = {};
fs.readFileSync(path.join(__dirname, '../plan-data.js'), 'utf8').split('\n').forEach(function(line){
  const m = line.match(/^var (\w+) = (.*);$/);
  if (m){ data[m[1]] = JSON.parse(m[2]); }
});
const model = new S.Model(data);
[0, 1, 2, 4, 8].forEach(function(w){
  const r = S.solve(model, {scenario:'central', allow:{convert:true, swap:true}, knobs:{feeder:w}});
  console.log('feeder x' + w, '| splits ES>MS, MS>HS', r.plan.splits, '(today ' + r.base.splits + ') | temporary-classroom student-years', r.plan.portableYears,
    '| moved', r.plan.moved, '| trip km', r.plan.totals[0].km.toFixed(2), '| total $M', (r.plan.parts.total / 1e6).toFixed(1));
});
