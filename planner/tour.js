// Guided tour: a pointer glides to each part of the page, clicks where a step
// needs it, and a callout explains what it does. Back, Next, Skip; arrow keys and Escape.
//
//   step = {at: what to point at, say: the callout, act: what the click does}
(function(){
'use strict';

var MOVE_MS = 700, CLICK_MS = 350;
var SEEN = 'planner-tour-seen';

function $(sel){ return document.querySelector(sel); }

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

// --- Pieces on the page ----------------------------------------------------

var css = document.createElement('style');
css.textContent = '#tour-hand{position:fixed;z-index:3001;width:28px;height:28px;pointer-events:none;transition:left ' + MOVE_MS + 'ms ease-in-out,top ' + MOVE_MS + 'ms ease-in-out;filter:drop-shadow(0 1px 2px rgba(0,0,0,.5))}'
  + '#tour-hand.click::after{content:"";position:absolute;left:-10px;top:-10px;width:20px;height:20px;border:3px solid #1f5f8b;border-radius:50%;animation:tour-ring ' + CLICK_MS + 'ms ease-out}'
  + '@keyframes tour-ring{from{transform:scale(.3);opacity:1}to{transform:scale(1.6);opacity:0}}'
  + '#tour-ring{position:fixed;z-index:3000;pointer-events:none;border:3px solid #1f5f8b;border-radius:8px;box-shadow:0 0 0 4000px rgba(0,0,0,.25);transition:all ' + MOVE_MS + 'ms ease-in-out}'
  + '#tour-say{position:fixed;z-index:3002;max-width:320px;background:#fff;color:#1d1d1f;border-radius:10px;padding:12px 14px;box-shadow:0 4px 18px rgba(0,0,0,.35);font:14px/1.45 -apple-system,"Segoe UI",Arial,sans-serif;transition:left ' + MOVE_MS + 'ms,top ' + MOVE_MS + 'ms}'
  + '#tour-say .n{font-size:12px;color:#5f6368;margin-bottom:4px}#tour-say .b{display:flex;gap:6px;margin-top:10px}#tour-say button{flex:1;font:13px sans-serif;padding:6px;border:1px solid #888;border-radius:6px;background:#fff;color:#1d1d1f;cursor:pointer}'
  + '#tour-say button.go{background:#1f5f8b;border-color:#1f5f8b;color:#fff}';
document.head.appendChild(css);

var hand, ring, say, step = -1, timer = null;

function build(){
  hand = document.createElement('div');
  hand.id = 'tour-hand';
  hand.innerHTML = '<svg viewBox="0 0 24 24" width="28" height="28"><path d="M4 2l16 9-7 1.5L16 21l-3 1.5-3.5-8.5L4 18z" fill="#fff" stroke="#111" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  ring = document.createElement('div');
  ring.id = 'tour-ring';
  say = document.createElement('div');
  say.id = 'tour-say';
  say.setAttribute('role', 'dialog');
  say.setAttribute('aria-live', 'polite');
  hand.style.left = (window.innerWidth / 2) + 'px';
  hand.style.top = (window.innerHeight / 2) + 'px';
  [ring, hand, say].forEach(function(n){ document.body.appendChild(n); });
  say.addEventListener('click', function(ev){
    var b = ev.target.dataset.b;
    if (b === 'next'){ go(step + 1); }
    if (b === 'back'){ go(step - 1); }
    if (b === 'skip'){ end(); }
  });
}

// Put the callout beside the target, inside the window
function place(box){
  var w = say.offsetWidth, h = say.offsetHeight, gap = 14, vw = window.innerWidth, vh = window.innerHeight;
  var x = box.right + gap, y = box.top;
  if (x + w > vw - 8){ x = box.left - w - gap; }
  if (x < 8){ x = Math.min(vw - w - 8, Math.max(8, box.left)); y = box.bottom + gap; }
  if (y + h > vh - 8){ y = Math.max(8, box.top - h - gap); }
  say.style.left = x + 'px';
  say.style.top = Math.max(8, Math.min(vh - h - 8, y)) + 'px';
}

function go(n){
  clearTimeout(timer);
  if (n < 0){ return; }
  if (n >= STEPS.length){ end(); return; }
  step = n;
  var s = STEPS[n], el = $(s.at);
  if (!el){ go(n + 1); return; }   // a part of the page not shown here, such as the phone layout
  if (el.scrollIntoView){ el.scrollIntoView({block:'nearest', behavior:'smooth'}); }

  // Move the pointer, then click if the step needs it, then show what happened
  setTimeout(function(){
    var box = el.getBoundingClientRect(), small = box.width < 400 && box.height < 300;
    ring.style.left = (box.left - 4) + 'px'; ring.style.top = (box.top - 4) + 'px';
    ring.style.width = (box.width + 8) + 'px'; ring.style.height = (box.height + 8) + 'px';
    hand.style.left = (box.left + (small ? box.width / 2 : Math.min(box.width / 2, 120))) + 'px';
    hand.style.top = (box.top + (small ? box.height / 2 : Math.min(box.height / 2, 120))) + 'px';
    say.innerHTML = '<div class="n">' + (n + 1) + ' of ' + STEPS.length + '</div>' + s.say +
      '<div class="b"><button data-b="back"' + (n ? '' : ' disabled') + '>Back</button><button data-b="skip">Skip</button><button data-b="next" class="go">' + (n === STEPS.length - 1 ? 'Done' : 'Next') + '</button></div>';
    place(box);
    timer = setTimeout(function(){
      if (s.click){ hand.classList.remove('click'); void hand.offsetWidth; hand.classList.add('click'); }
      if (s.act){ s.act(); }
      // The action may have changed the target's size: measure again
      setTimeout(function(){
        var now = $(s.at) ? $(s.at).getBoundingClientRect() : box;
        ring.style.left = (now.left - 4) + 'px'; ring.style.top = (now.top - 4) + 'px';
        ring.style.width = (now.width + 8) + 'px'; ring.style.height = (now.height + 8) + 'px';
        place(now);
      }, 80);
    }, MOVE_MS);
  }, 250);
}

function keys(ev){
  if (step < 0){ return; }
  if (ev.key === 'ArrowRight'){ go(step + 1); }
  if (ev.key === 'ArrowLeft'){ go(step - 1); }
  if (ev.key === 'Escape'){ end(); }
}

function start(){
  if (!hand){ build(); }
  [ring, hand, say].forEach(function(n){ n.style.display = ''; });
  document.addEventListener('keydown', keys);
  go(0);
}
function end(){
  clearTimeout(timer);
  step = -1;
  [ring, hand, say].forEach(function(n){ n.style.display = 'none'; });
  document.removeEventListener('keydown', keys);
  try { localStorage.setItem(SEEN, '1'); } catch (e){}
}

document.getElementById('tourBtn').addEventListener('click', start);

// First visit on a big screen: offer it once
try {
  if (!localStorage.getItem(SEEN) && window.innerWidth > 700 && !location.hash){ setTimeout(start, 1500); }
} catch (e){}
})();
