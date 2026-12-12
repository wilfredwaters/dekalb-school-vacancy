// The planner's tour. Engine: ../tour.js.
(function(){
'use strict';

var STEPS = [
  {at:'#map', say:'This is DeKalb County. Each small area is a planning unit, the piece the district uses to draw zones. Its color shows how full its school would be: red over capacity, green about right, yellow mostly empty.', act:function(){ Planner.view('map'); Planner.level(0); }},
  {at:'#pick', say:'Start with "Today": today\'s buildings and zones, with the students expected in each year. Red in the north means children in temporary classrooms.', click:true, act:function(){ Planner.pick('today'); }},
  {at:'#yrs [data-year="2031"]', say:'Pick a year. 2026 is the district\'s October count; 2031, 2036 and 2046 use forecasts of where children will live.', click:true, act:function(){ Planner.year(2031); }},
  {at:'#detail', say:'Point at any area or school and its details appear here. This is Ashford Park Elementary: 480 seats, 16 portable classrooms, and many more children zoned for it.', act:function(){ Planner.place(113); }},
  {at:'#pick', say:'Now "Reassign only": nothing built or demolished. The planner only redraws zones, and may change a building\'s level.', click:true, act:function(){ Planner.pick('reassign'); }},
  {at:'#verdict', say:'The verdict: what the plan costs a year, how many student-years in temporary classrooms it leaves, how many students change school, and how many feeder patterns split.'},
  {at:'#feeders', say:'Feeder flexibility: the same plan solved five times, from ignoring feeder patterns to holding them strictly. Keeping classmates together costs seats: the stricter the feeders, the more students stay in temporary classrooms.'},
  {at:'#actions', say:'What the plan does, phase by phase, with the reason for each change. Point at one to see it on the map.'},
  {at:'[data-view="grid"]', say:'Compare plans shows every plan side by side: the same map and the same numbers for each, so you can see the trade-offs at a glance.', click:true, act:function(){ Planner.view('grid'); }},
  {at:'#grid .tile[data-key="ladder"]', say:'"Reassign, then build" starts from the reassign-only plan and asks what building is still needed after that. Click any plan to open it on the map.'},
  {at:'#knobs', say:'Your settings. Every effect is priced in dollars a year. Slide up what matters more to you, such as short trips or fewer students moved, and down what matters less.', act:function(){ Planner.view('map'); }},
  {at:'#run', say:'Then solve your plan. It appears as "My plan", on the map and in the comparison. "Copy link" shares your settings.'},
  {at:'#explainBtn', say:'"Explain this plan" says what was solved, for a 6-year-old, a 12-year-old or an 18-year-old.', click:true, act:function(){ Planner.explain(6); }},
  {at:'.dock-tab:nth-of-type(2)', say:'Minimize the details panel with this tab when you just want to look at the map. Pointing at things then shows only their names.', act:function(){ Planner.closeExplain(); }}
];

Tour.offer(STEPS, {button:'tourBtn', seen:'planner-tour-seen'});
})();
