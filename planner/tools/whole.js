// How the "zones in one piece" weight trades against crowding: node tools/whole.js
const fs = require('fs');
const path = require('path');
const S = require('../solver.js');
const data = {};
fs.readFileSync(path.join(__dirname, '../plan-data.js'), 'utf8').split('\n').forEach(function(line){
  const m = line.match(/^var (\w+) = (.*);$/);
  if (m){ data[m[1]] = JSON.parse(m[2]); }
});
const model = new S.Model(data);
[1, 0.5, 0.33, 0.2].forEach(function(w){
  const r = S.solve(model, {scenario:'central', allow:{convert:true, swap:true}, knobs:{whole:w}});
  console.log('whole x' + w, '| temporary-classroom student-years', r.plan.portableYears, '| moved', r.plan.moved, '| pieces', r.plan.pieces, '(today ' + r.base.pieces + ') | splits', r.plan.splits);
});
