// Magilu Finance · enviar una ruta a Google Maps o a Apple Maps, con todas las paradas en orden.
// Sale desde donde estés. Se parte en tramos de 9 tiendas, que es lo que admite Google Maps en una ruta.
(function () {
  'use strict';
  var TRAMO = 9;
  function enc(s) { return encodeURIComponent(s); }
  // Lo que se le da a Maps de cada tienda: el punto si lo colocaste a mano; si no, su dirección escrita (Maps la busca mejor que nosotros)
  function destino(s) {
    if (typeof s.lat === 'number' && typeof s.lng === 'number') return s.lat + ',' + s.lng;
    var cp = String(s.cp || '').replace(/\D/g, ''); if (cp.length === 4) cp = '0' + cp;
    var ciudad = String(s.ciudad || '').replace(/\(.*?\)/g, '').split('/').pop().trim();
    var zona = [cp, ciudad].filter(Boolean).join(' ');
    return [String(s.direccion || '').trim() || s.nombre, zona].filter(Boolean).join(', ');
  }
  function google(stops) {
    var d = stops.map(destino), fin = d.pop();
    return 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + enc(fin) + (d.length ? '&waypoints=' + d.map(enc).join('%7C') : '');
  }
  function apple(stops) { return 'https://maps.apple.com/?dirflg=d' + stops.map(function (s) { return '&daddr=' + enc(destino(s)); }).join(''); }
  function tramos(stops) { var out = []; for (var i = 0; i < stops.length; i += TRAMO) out.push(stops.slice(i, i + TRAMO)); return out; }

  function abrir(stops, titulo) {
    stops = (stops || []).filter(Boolean);
    if (!stops.length || !window.MFUI) return;
    var tr = tramos(stops), n = stops.length;
    var sh = MFUI.sheet('Abrir la ruta en Maps', '<h2>' + MFUI.esc(titulo || 'Abrir en Maps') + '</h2><p class="ui-note">' + n + (n === 1 ? ' tienda' : ' tiendas, en el orden de la lista') + '. Sale desde donde estés.'
      + (tr.length > 1 ? ' Va en ' + tr.length + ' tramos porque Maps admite 9 paradas por ruta.' : '') + '</p>');
    var box = document.createElement('div'); box.style.cssText = 'display:grid;gap:8px;margin-top:12px';
    function fila(txt, href, cta) {
      var a = document.createElement('a'); a.className = cta ? 'ui-cta' : 'ui-btn2'; a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = txt;
      a.style.cssText = 'display:flex;align-items:center;justify-content:center;text-decoration:none;min-height:54px;padding:0 16px;text-align:center';
      a.addEventListener('click', function () { setTimeout(MFUI.closeSheet, 300); }); box.appendChild(a);
    }
    var desde = 0;
    tr.forEach(function (t) {
      var rango = tr.length > 1 ? ' · tiendas ' + (desde + 1) + ' a ' + (desde + t.length) : '';
      fila('Google Maps' + rango, google(t), true); fila('Apple Maps' + rango, apple(t), false); desde += t.length;
    });
    sh.appendChild(box);
    var p = document.createElement('p'); p.className = 'ui-note'; p.style.marginTop = '10px';
    p.textContent = 'Google Maps recibe todas las paradas. Apple Maps a veces solo coge la primera: si te pasa, usa Google Maps.';
    sh.appendChild(p);
  }
  window.MFMAPS = { abrir: abrir, google: google, apple: apple, destino: destino, tramos: tramos };
})();
