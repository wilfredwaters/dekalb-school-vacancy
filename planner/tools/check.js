// Scenario checks: node tools/check.js
const fs = require('fs');
const path = require('path');
const S = require('../solver.js');
const data = {};
fs.readFileSync(path.join(__dirname, '../plan-data.js'), 'utf8').split('\n').forEach(function(line){
  const m = line.match(/^var (\w+) = (.*);$/);
  if (m){ data[m[1]] = JSON.parse(m[2]); }
});
const model = new S.Model(data);
const reassign = {close:false, convert:true, swap:true, add:false, build:false};
const all = {close:true, convert:true, swap:true, add:true, build:true};
const AP = model.index[113];

['low', 'central', 'high'].forEach(function(scenario){
  const a = S.solve(model, {scenario:scenario, allow:reassign, knobs:{}});
  const b = S.solve(model, {scenario:scenario, allow:all, knobs:{}, from:a.plan});
  const ap = a.plan.loads[0][113], apb = a.base.loads[0][113];
  console.log(scenario, '| base portable yrs', a.base.portableYears, 'pieces', a.base.pieces,
    'splits', a.base.splits, '| reassign: portable', a.plan.portableYears, 'splits', a.plan.splits, 'moved', a.plan.moved, 'pieces', a.plan.pieces, 'actions', a.actions.length,
    '| then build: portable', b.plan.portableYears, 'building $M/yr', (b.plan.parts.building / 1e6).toFixed(1),
    'actions', JSON.stringify(b.actions.reduce(function(n, x){ n[x.type] = (n[x.type] || 0) + 1; return n; }, {})),
    '| Ashford Park 480 seats: today zones', apb, 'reassigned', ap);
});
