// Two modes in one app: "Today and history" (this page) and "Plan to 2046"
// (planner/, loaded on first use and shown full screen over this page).
//
//   #plan               opens planning
//   #plan&trips=2&...   opens planning with shared settings
(function(){
'use strict';

var frame = document.getElementById('planFrame');

function plan(settings){
  if (!frame.src){ frame.src = 'planner/?embedded' + (settings ? '#' + settings : ''); }
  frame.hidden = false;
  if (location.hash.indexOf('#plan') !== 0){ history.replaceState(null, '', '#plan'); }
  document.title = 'DeKalb School Planner';
}
function today(){
  frame.hidden = true;
  history.replaceState(null, '', location.pathname + location.search);
  document.title = "DeKalb's Empty Seats";
}

document.querySelector('.modes [data-mode="plan"]').addEventListener('click', function(){ plan(); });
window.addEventListener('message', function(ev){
  if (ev.origin === location.origin && ev.data && ev.data.mode === 'today'){ today(); }
});

if (location.hash.indexOf('#plan') === 0){ plan(location.hash.slice(6)); }
})();
