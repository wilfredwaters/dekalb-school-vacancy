// Solves plans off the main thread, so the page stays responsive.
// Message in: {id, settings}. Messages out: {id, round, total} while solving, then {id, result}.
importScripts('plan-data.js', 'solver.js');

var model = new Solver.Model({YEARS:YEARS, UNITS:UNITS, NEXT:NEXT, BUILDINGS:BUILDINGS, SITES:SITES, SUPT:SUPT});

onmessage = function(e){
  var id = e.data.id;
  var result = Solver.solve(model, e.data.settings, function(round, total){ postMessage({id:id, round:round, total:total}); });
  postMessage({id:id, result:result});
};
