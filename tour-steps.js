// The tour of "Today and history". Engine: tour.js.
(function(){
'use strict';

var ASHFORD_PARK = 113;

var STEPS = [
  {at:'#map', say:'Each zone is colored by how full its school is: red over capacity, green about full, yellow mostly empty. The number is the school\'s empty seats; "over" means students beyond capacity.', act:function(){ Seats.level('es'); Seats.go(Seats.COUNT_YEAR); }},
  {at:'#levels', say:'Switch between elementary, middle and high school zones, or "All" to see every school at once.', click:true, act:function(){ Seats.level('hs'); }},
  {at:'#layers', say:'The legend is also the layer list. Tick a layer on or off, or tap a category to hide it. A dashed outline marks zones where no high school diploma drives vulnerability; blue marks poverty.', act:function(){ Seats.level('es'); }},
  {at:'#detail', say:'Point at any zone or school and its details appear here. Ashford Park Elementary has 849 students in 480 seats, 16 portable classrooms and a zone that kept growing.', act:function(){ Seats.school(ASHFORD_PARK); }},
  {at:'#find', say:'Find any school by typing part of its name, and sort the list by emptiest, fullest or A to Z.'},
  {at:'#slider', say:'The timeline runs from 1970 to 2026, then the district\'s forecast for 2029. Past years show schools as circles, because the old zone lines are not available.', act:function(){ Seats.level('all'); Seats.go(1975); }},
  {at:'#play', say:'Press Play to watch 56 years. In 1970 DeKalb\'s schools held three students for every two seats; by 2026 one seat in four was empty.'},
  {at:'#chart', say:'The chart shows students against seats for the level you chose. Red means overfull, yellow means empty seats. Click it to jump to a year.'},
  {at:'.modes [data-mode="plan"]', say:'"Plan to 2046" opens the planner: redraw every zone, decide what each building is for, and compare plans side by side.', act:function(){ Seats.level('es'); Seats.go(Seats.COUNT_YEAR); }},
  {at:'.dock-tab:nth-of-type(2)', say:'Minimize the details panel with this tab when you just want the map. Pointing at things then shows only their names.'}
];

Tour.offer(STEPS, {button:'tourBtn', seen:'seats-tour-seen', done:function(){ Seats.level('es'); Seats.go(Seats.COUNT_YEAR); }});
})();
