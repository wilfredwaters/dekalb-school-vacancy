// Guided tour, shared by both modes of the app: a pointer glides to each part of
// the page, clicks where a step needs it, and a callout explains what it does.
// Back, Next, Skip; arrow keys and Escape.
//
//   Tour.offer(steps, {button, seen, done})
//   step = {at: what to point at, say: the callout, click: show a click, act: what the click does}
(function(){
'use strict';

var MOVE_MS = 700, CLICK_MS = 350;

function $(sel){ return document.querySelector(sel); }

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

var hand, ring, say, step = -1, timer = null, STEPS = [], opts = {};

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

function start(steps, o){
  STEPS = steps; opts = o || {};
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
  if (opts.done){ opts.done(); }
  try { localStorage.setItem(opts.seen, '1'); } catch (e){}
}

// A button starts the tour; a first visit on a big screen gets it once, unasked
function offer(steps, o){
  document.getElementById(o.button).addEventListener('click', function(){ start(steps, o); });
  try {
    if (!localStorage.getItem(o.seen) && window.innerWidth > 700 && !location.hash){ setTimeout(function(){ start(steps, o); }, 1500); }
  } catch (e){}
}

window.Tour = {offer:offer, start:start};
})();
