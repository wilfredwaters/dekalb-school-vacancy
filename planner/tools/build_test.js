// Does any setting make the solver build or add seats? node tools/build_test.js
const fs = require('fs');
const path = require('path');
const S = require('../solver.js');
const data = {};
fs.readFileSync(path.join(__dirname, '../plan-data.js'), 'utf8').split('\n').forEach(function(line){
  const m = line.match(/^var (\w+) = (.*);$/);
  if (m){ data[m[1]] = JSON.parse(m[2]); }
});
const model = new S.Model(data);
const all = {convert:true, swap:true, close:true, add:true, build:true};
const tests = [
  ['central, defaults', 'central', {}],
  ['high growth', 'high', {}],
  ['high, moves cost 4x', 'high', {stability:4}],
  ['high, moves 4x, building half price', 'high', {stability:4, building:0.5}],
  ['high, moves 8x, crowding 4x', 'high', {stability:8, crowding:4}],
  ['high, zones in one piece 4x, feeders 4x', 'high', {whole:4, feeder:4}]
];
tests.forEach(function(t){
  const r = S.solve(model, {scenario:t[1], committed:true, allow:all, knobs:t[2]});
  const n = {};
  r.actions.forEach(function(a){ n[a.type] = (n[a.type] || 0) + 1; });
  console.log(t[0].padEnd(42), JSON.stringify(n), '| temporary-classroom yrs', r.plan.portableYears, '| moved', r.plan.moved,
    r.actions.filter(function(a){ return a.type === 'new' || a.type === 'add'; }).map(function(a){ return a.type + ' ' + a.name; }).join('; '));
});
