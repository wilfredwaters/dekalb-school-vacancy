// "Where am I?" button, the same file in every GIS for Equity app.
//
//   var locate = locateMe(map, options);   adds the button, bottom right
//   locate.button()                        another one, for a 3D view or globe
//
// A press asks the browser for one GPS fix, draws a blue dot, moves the map
// there and says how exact the fix is. Back returns to the old view.
// Nothing is stored or sent.
//
// Options, all optional:
//   zoom()     zoom level to move to
//   area       [[south, west], [north, east]] with data; place: its name
//   found(me)  text to show instead of the standard one
//   pads()     {left, right}: pixels of the map under panels
//   where()    returns a function that restores the current view
//   go(me)     moves the view, in place of the standard move
//   after()    runs after each move
(function(){
var WAIT_MS = 15000, FRESH_MS = 10000;
var FT_PER_M = 3.281, FT_PER_MILE = 5280;
var RING_MIN_PX = 12;         // smaller accuracy rings hide under the dot
var DENIED = 1;               // GeolocationPositionError.PERMISSION_DENIED
var ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 1v5M12 18v5M1 12h5M18 12h5"/></svg>';

var css = document.createElement('style');
css.textContent = '.me-btn{display:flex;align-items:center;justify-content:center;width:34px;height:34px;padding:0;border:1px solid #888;border-radius:4px;background:#fff;color:#1a73e8;cursor:pointer}'
  + '.me-btn[aria-busy="true"]{opacity:.5}'
  + '.me-dot{border-radius:50%;background:#1a73e8;border:3px solid #fff;box-shadow:0 0 0 1px #1a73e8,0 1px 5px rgba(0,0,0,.5);box-sizing:border-box}'
  + '.me-ring{border-radius:50%;background:rgba(26,115,232,.15);border:1px solid rgba(26,115,232,.6);box-sizing:border-box}'
  + '.me-say{position:absolute;bottom:30px;z-index:1200;max-width:280px;padding:8px 10px;border-radius:6px;background:#fff;color:#222;font:13px/1.4 sans-serif;box-shadow:0 1px 8px rgba(0,0,0,.4);cursor:default}'
  + '.me-say[hidden]{display:none}'
  + '.me-say button{margin:6px 6px 0 0;padding:4px 10px;border:1px solid #888;border-radius:5px;background:#fff;color:#222;font:12px sans-serif;cursor:pointer}'
  + '@media (max-width:700px){.me-say{top:8px;bottom:auto;max-width:calc(100% - 76px);box-sizing:border-box}}';
document.head.appendChild(css);

// 12 m -> "40 ft"; 2,000 m -> "1.2 miles".
function dist(m){
  var ft = m * FT_PER_M;
  return ft < 1000 ? Math.max(10, Math.round(ft / 10) * 10) + ' ft' : (ft / FT_PER_MILE).toFixed(1) + ' miles';
}

window.locateMe = function(map, o){
  var buttons = [], layers = [], busy = false;
  var box = map.getContainer().closest('#mapbox') || map.getContainer();
  map.createPane('me').style.zIndex = 690;
  map.getPane('me').style.pointerEvents = 'none';

  var note = document.createElement('div');
  note.className = 'me-say';
  note.hidden = true;
  note.setAttribute('role', 'status');
  box.appendChild(note);
  L.DomEvent.disableClickPropagation(note);

  function pads(){ return o.pads ? o.pads() : {left:0, right:0}; }

  function say(text, back){
    note.textContent = text;
    var row = note.appendChild(document.createElement('div'));
    function add(label, fn){
      var b = row.appendChild(document.createElement('button'));
      b.type = 'button';
      b.textContent = label;
      b.onclick = function(){ note.hidden = true; if(fn){ fn(); } };
    }
    if(back){ add('Back', back); }
    add('Close');
    note.hidden = false;
    note.style.right = pads().right + 56 + 'px';
  }

  function disc(me, cls, px){
    return L.marker([me.lat, me.lng], {pane:'me', interactive:false, keyboard:false,
      icon:L.divIcon({className:cls, iconSize:[px, px]})}).addTo(map);
  }
  // The ring is sized in pixels, so it is redrawn on zoom.
  function draw(me){
    layers.forEach(function(l){ map.removeLayer(l); });
    var edge = L.latLng(me.lat, me.lng).toBounds(me.acc * 2);
    var px = Math.abs(map.latLngToLayerPoint(edge.getNorthEast()).x - map.latLngToLayerPoint(edge.getSouthWest()).x);
    layers = px > RING_MIN_PX * 2 ? [disc(me, 'me-ring', px)] : [];
    layers.push(disc(me, 'me-dot', 18));
  }

  // Center the point in the part of the map the panels leave free.
  function move(me){
    var z = Math.min(o.zoom ? o.zoom() : 12, map.getMaxZoom()), p = pads();
    var c = map.project([me.lat, me.lng], z).add([(p.right - p.left) / 2, 0]);
    map.setView(map.unproject(c, z), z, {animate:false});
  }
  function where(){
    var c = map.getCenter(), z = map.getZoom();
    return function(){ map.setView(c, z, {animate:false}); if(o.after){ o.after(); } };
  }

  function text(me){
    var out = o.area && !L.latLngBounds(o.area).contains([me.lat, me.lng]);
    return 'You are here, to within about ' + dist(me.acc) + '.' + (out ? ' This is outside ' + o.place + ', so the map has no data here.' : '');
  }

  function done(){
    busy = false;
    buttons.forEach(function(b){ b.removeAttribute('aria-busy'); });
  }
  function ok(pos){
    done();
    var me = locate.me = {lat:pos.coords.latitude, lng:pos.coords.longitude, acc:pos.coords.accuracy};
    var back = (o.where || where)(), msg = o.found ? o.found(me) : text(me);
    (o.go || move)(me);
    draw(me);
    if(o.after){ o.after(); }
    say(msg, back);
  }
  function fail(e){
    done();
    say(e && e.code === DENIED ? 'Location is blocked. Allow it for this site in your browser and device settings, then try again.'
      : 'Could not get your location. Try again, or move near a window.');
  }
  function press(){
    if(busy){ return; }
    if(!navigator.geolocation){ fail(); return; }
    busy = true;
    buttons.forEach(function(b){ b.setAttribute('aria-busy', 'true'); });
    navigator.geolocation.getCurrentPosition(ok, fail, {enableHighAccuracy:true, timeout:WAIT_MS, maximumAge:FRESH_MS});
  }

  var locate = {me:null, dist:dist, button:function(){
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'me-btn';
    b.title = 'Show my location';
    b.setAttribute('aria-label', b.title);
    b.innerHTML = ICON;
    b.onclick = press;
    L.DomEvent.disableClickPropagation(b);
    buttons.push(b);
    return b;
  }};
  var ctl = L.control({position:'bottomright'});
  ctl.onAdd = function(){
    var d = L.DomUtil.create('div', 'leaflet-control');
    d.appendChild(locate.button());
    return d;
  };
  ctl.addTo(map);
  map.on('zoomend', function(){ if(locate.me){ draw(locate.me); } });
  return locate;
};
})();
