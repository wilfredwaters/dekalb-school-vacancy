// Docked panels and playback speed, the same file in every GIS for Equity app.
//
//   +-------+---------------+-------+
//   | panel | map           | panel |   each panel has its own part of the
//   |      <|               |>      |   screen; its edge drags to resize and
//   +-------+---------------+-------+   its tab (<) hides it for more map
//
//   dock.panel({id, side, width, bottom})  dock a floating panel beside #map
//   dock.tab({side, at, bottom, off})      only the tab: switches body class `off`
//   dock.edge({side, at, bottom, size, set})  only the edge to drag
//   dock.speed(play)                       adds 1x 2x 4x 0.5x after the Play
//                                          button; returns a function giving the speed
//
// side: 'left' or 'right'. bottom: height of the strip under the map (CSS).
// Phones keep their own layout: nothing here shows at 700px or less.
(function(){
var MIN_W = 220, MAP_LEAST = 240, NUDGE = 20, SPEEDS = [1, 2, 4, 0.5];
var root = document.documentElement;

function css(text){ var s = document.createElement('style'); s.textContent = text; document.head.appendChild(s); }
function desktop(text){ css('@media (min-width:701px){' + text + '}'); }
// Leaflet and the charts redraw on a window resize event.
function redraw(){ window.dispatchEvent(new Event('resize')); }

css('.dock-tab,.dock-edge{display:none}');
desktop('.dock-tab{display:block;position:absolute;z-index:960;width:18px;height:56px;min-height:0;margin:0;padding:0;border:1px solid #888;background:#fff;color:#222;font:700 14px/1 sans-serif;cursor:pointer}'
  + '.dock-edge{display:block;position:absolute;top:0;width:10px;z-index:950;cursor:col-resize;touch-action:none}'
  + '.dock-edge:hover,.dock-edge:focus{outline:none;background:rgba(128,128,128,.3)}');

function tab(o){
  var b = document.createElement('button'), left = o.side === 'left';
  b.type = 'button';
  b.className = 'dock-tab';
  b.style.cssText = o.side + ':' + o.at + ';top:calc((100% - ' + o.bottom + ') / 2 - 28px);border-radius:' + (left ? '0 6px 6px 0' : '6px 0 0 6px') + ';border-' + o.side + ':0';
  function name(){
    var gone = document.body.classList.contains(o.off);
    b.textContent = gone === left ? '›' : '‹';
    b.title = (gone ? 'Show' : 'Hide') + ' the ' + o.side + ' panel';
    b.setAttribute('aria-label', b.title);
  }
  b.onclick = function(){ document.body.classList.toggle(o.off); name(); redraw(); };
  name();
  document.body.appendChild(b);
}

function edge(o){
  var e = document.createElement('div'), sign = o.side === 'left' ? 1 : -1, from = null;
  e.className = 'dock-edge';
  e.tabIndex = 0;
  e.setAttribute('role', 'separator');
  e.setAttribute('aria-orientation', 'vertical');
  e.setAttribute('aria-label', 'Drag to resize the ' + o.side + ' panel');
  e.style.cssText = o.side + ':calc(' + o.at + ' - 5px);bottom:' + o.bottom;
  function set(px){ o.set(Math.max(MIN_W, Math.min((window.innerWidth - MAP_LEAST) / 2, px))); redraw(); }
  e.addEventListener('pointerdown', function(ev){ e.setPointerCapture(ev.pointerId); from = {x:ev.clientX, w:o.size()}; });
  e.addEventListener('pointermove', function(ev){ if(from){ set(from.w + sign * (ev.clientX - from.x)); } });
  ['pointerup', 'pointercancel'].forEach(function(t){ e.addEventListener(t, function(){ from = null; }); });
  e.addEventListener('keydown', function(ev){
    var d = {ArrowRight:NUDGE, ArrowLeft:-NUDGE}[ev.key];
    if(d){ ev.preventDefault(); set(o.size() + sign * d); }
  });
  document.body.appendChild(e);
}

function panel(o){
  var w = '--dock-' + o.side, at = w + '-at', off = 'no-' + o.side, id = '#' + o.id;
  css(':root{' + w + ':min(' + o.width + 'px,34vw)}body{' + at + ':var(' + w + ')}body.' + off + '{' + at + ':0px}');
  desktop('#map{' + o.side + ':var(' + at + ')}'
    + id + '{position:absolute;top:0;' + (o.side === 'left' ? 'left:0;right:auto' : 'right:0;left:auto') + ';bottom:' + o.bottom + ';width:var(' + w + ');max-width:none;max-height:none;'
    + 'overflow:auto;box-sizing:border-box;border-width:0 1px;border-radius:0;box-shadow:none;background:var(--bg)}'
    + 'body.' + off + ' ' + id + ',body.' + off + ' .dock-edge-' + o.side + '{display:none}');
  edge({side:o.side, at:'var(' + at + ')', bottom:o.bottom, size:function(){ return document.getElementById(o.id).offsetWidth; },
    set:function(px){ root.style.setProperty(w, px + 'px'); }});
  document.body.lastChild.classList.add('dock-edge-' + o.side);
  tab({side:o.side, at:'var(' + at + ')', bottom:o.bottom, off:off});
}

function speed(play){
  var i = 0, b = document.createElement('button');
  b.type = 'button';
  b.id = 'speed';
  b.title = 'Playback speed';
  function name(){ b.textContent = SPEEDS[i] + '×'; b.setAttribute('aria-label', 'Playback speed ' + b.textContent); }
  b.onclick = function(){ i = (i + 1) % SPEEDS.length; name(); };
  name();
  play.after(b);
  return function(){ return SPEEDS[i]; };
}

window.dock = {panel:panel, tab:tab, edge:edge, speed:speed};
})();