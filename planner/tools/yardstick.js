// Doing nothing must cost the same whatever the plan: node tools/yardstick.js
const fs = require('fs');
const path = require('path');
const S = require('../solver.js');
const data = {};
fs.readFileSync(path.join(__dirname, '../plan-data.js'), 'utf8').split('\n').forEach(function(line){
  const m = line.match(/^var (\w+) = (.*);$/);
  if (m){ data[m[1]] = JSON.parse(m[2]); }
});
const model = new S.Model(data);
[{}, {trips:3}, {equity:3}, {empty:2, running:1.5}].forEach(function(knobs){
  const r = S.solve(model, {scenario:'central', allow:{convert:true, swap:true}, knobs:knobs});
  console.log(JSON.stringify(knobs), '| doing nothing, standard', (r.base.standard.total / 1e6).toFixed(1), '| own weights', (r.base.parts.total / 1e6).toFixed(1), '| plan, standard', (r.plan.standard.total / 1e6).toFixed(1));
});
