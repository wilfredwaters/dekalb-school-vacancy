// Hatch fills for poverty and no-diploma areas, shared by both modes of the app.
//
//   poverty     ////  blue lines at 45 degrees
//   no diploma  \\\\  black lines at 135 degrees      both: crossed
//
// Hatch.into(svg) adds the patterns to a Leaflet SVG renderer's element once;
// a shape then fills with fillColor 'url(#hatch-pov)' or 'url(#hatch-dip)'.
(function(){
'use strict';

var GAP = 7;          // px between lines: the zone colors still show through
var WIDTH = 0.5;      // px line width
var NS = 'http://www.w3.org/2000/svg';
var KINDS = {pov:{angle:45, color:'#2446c8'}, dip:{angle:135, color:'#000'}};

function into(svg){
  if (!svg || svg.querySelector('#hatch-pov')){ return; }
  var defs = svg.querySelector('defs') || svg.insertBefore(document.createElementNS(NS, 'defs'), svg.firstChild);
  Object.keys(KINDS).forEach(function(k){
    var p = document.createElementNS(NS, 'pattern'), line = document.createElementNS(NS, 'line');
    p.setAttribute('id', 'hatch-' + k);
    p.setAttribute('patternUnits', 'userSpaceOnUse');
    p.setAttribute('width', GAP);
    p.setAttribute('height', GAP);
    p.setAttribute('patternTransform', 'rotate(' + KINDS[k].angle + ')');
    line.setAttribute('x1', GAP / 2); line.setAttribute('y1', 0);
    line.setAttribute('x2', GAP / 2); line.setAttribute('y2', GAP);
    line.setAttribute('stroke', KINDS[k].color);
    line.setAttribute('stroke-width', WIDTH);
    p.appendChild(line);
    defs.appendChild(p);
  });
}

// Style for a hatched shape: the pattern only, no outline, not clickable
function style(kind){ return {stroke:false, fill:true, fillColor:'url(#hatch-' + kind + ')', fillOpacity:1, interactive:false}; }

window.Hatch = {into:into, style:style, GAP:GAP, KINDS:KINDS};
})();
