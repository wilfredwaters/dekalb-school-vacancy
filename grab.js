// Phone grab bar between map and sheet (same as the regime-change app).
// Drag: the map takes any height from 15% to 90% of the screen and stays
// there. Tap: steps through 25%, 50% and 85%. Leaflet redraws on the
// window resize event fired after each change.
(function(){
var SNAPS = [0.25, 0.5, 0.85], MAP_MIN = 0.15, MAP_MAX = 0.9, TAP_PX = 6;
var grab = document.getElementById('grab'), mapEl = document.getElementById('map');
var drag = null, snap = 1;

function setMapH(px){
  var vh = window.innerHeight;
  px = Math.max(vh * MAP_MIN, Math.min(vh * MAP_MAX, px));
  document.documentElement.style.setProperty('--mapH', px + 'px');
  window.dispatchEvent(new Event('resize'));
}
function nearest(){
  var share = mapEl.offsetHeight / window.innerHeight, best = 0;
  SNAPS.forEach(function(s, i){ if(Math.abs(s - share) < Math.abs(SNAPS[best] - share)){ best = i; } });
  return best;
}

grab.addEventListener('pointerdown', function(e){
  grab.setPointerCapture(e.pointerId);
  drag = {y:e.clientY, h:mapEl.offsetHeight, moved:false};
});
grab.addEventListener('pointermove', function(e){
  if(!drag){ return; }
  var dy = e.clientY - drag.y;
  if(Math.abs(dy) > TAP_PX){ drag.moved = true; }
  if(drag.moved){ setMapH(drag.h + dy); }
});
grab.addEventListener('pointerup', function(){
  if(!drag){ return; }
  if(drag.moved){ snap = nearest(); }
  else { snap = (snap + 1) % SNAPS.length; setMapH(window.innerHeight * SNAPS[snap]); }
  drag = null;
});
grab.addEventListener('keydown', function(e){
  if(e.key === 'ArrowUp'){ e.preventDefault(); snap = Math.max(0, snap - 1); setMapH(window.innerHeight * SNAPS[snap]); }
  if(e.key === 'ArrowDown'){ e.preventDefault(); snap = Math.min(SNAPS.length - 1, snap + 1); setMapH(window.innerHeight * SNAPS[snap]); }
});
})();
