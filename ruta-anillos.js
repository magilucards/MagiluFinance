// Magilu Finance · Anillos de la ruta del día (Inicio y Ruta)
// ----------------------------------------------------------------------------
// Tres anillos concéntricos, de fuera a dentro:
//   1. Visitas: tiendas hechas / tiendas de la ruta
//   2. Hoy: recaudado neto del día. Se llena al llegar al objetivo ideal alto
//      (800 €) y lleva una marca en el mínimo ideal (650 €)
//   3. Mes: recaudado neto del mes sobre el mínimo mensual (7.200 €)
// Solo dibuja: los números vienen de ruta_panel().
// ----------------------------------------------------------------------------
(function () {
  'use strict';
  var COL = { visitas: 'var(--blue)', dia: 'var(--up)', mes: 'var(--ic-violet)' };

  function num(v) { var x = parseFloat(v); return isNaN(x) ? 0 : x; }

  // Resumen de una persona de ruta_panel() con sus tres porcentajes (0..1)
  function nums(p, obj) {
    var paradas = (p && p.paradas) || [];
    var hechas = paradas.filter(function (s) { return !!s.hecho_at; }).length;
    var dia = num(p && p.dia), mes = num(p && p.mes);
    var min = num(obj && obj.dia_min) || 650, max = num(obj && obj.dia_max) || 800, mesMin = num(obj && obj.mes_min) || 7200;
    return {
      total: paradas.length, hechas: hechas, dia: dia, mes: mes, min: min, max: max, mesMin: mesMin,
      fVisitas: paradas.length ? hechas / paradas.length : 0,
      fDia: Math.min(dia / max, 1), fMes: Math.min(mes / mesMin, 1),
      diaOk: dia >= min, diaTop: dia >= max, mesOk: mes >= mesMin
    };
  }

  function arc(c, r, w, frac, color) {
    var len = 2 * Math.PI * r, on = Math.max(0, Math.min(frac, 1)) * len;
    var s = '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="' + w + '" opacity=".16"/>';
    if (on > 0.5) s += '<circle class="mf-ring-arc" cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="' + w
      + '" stroke-linecap="round" stroke-dasharray="' + on.toFixed(2) + ' ' + (len - on + 1).toFixed(2) + '" transform="rotate(-90 ' + c + ' ' + c + ')"/>';
    return s;
  }

  // SVG con los tres anillos. size en px.
  function svg(p, obj, size) {
    var n = nums(p, obj), c = size / 2, w = Math.max(5, Math.round(size * 0.105)), gap = Math.max(2, Math.round(size * 0.022));
    var r1 = c - w / 2 - 1, r2 = r1 - w - gap, r3 = r2 - w - gap;
    var s = '<svg viewBox="0 0 ' + size + ' ' + size + '" width="' + size + '" height="' + size + '" role="img" aria-label="Visitas ' + n.hechas + ' de ' + n.total
      + ', hoy ' + Math.round(n.fDia * 100) + ' por ciento del objetivo, mes ' + Math.round(n.fMes * 100) + ' por ciento del mínimo">';
    s += arc(c, r1, w, n.fVisitas, COL.visitas) + arc(c, r2, w, n.fDia, COL.dia) + arc(c, r3, w, n.fMes, COL.mes);
    // Marca del mínimo ideal del día (650 de 800) sobre el segundo anillo
    var a = (n.min / n.max) * 2 * Math.PI - Math.PI / 2, x1 = c + (r2 - w / 2) * Math.cos(a), y1 = c + (r2 - w / 2) * Math.sin(a),
      x2 = c + (r2 + w / 2) * Math.cos(a), y2 = c + (r2 + w / 2) * Math.sin(a);
    s += '<line x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + '" stroke="var(--card)" stroke-width="2"/>';
    return s + '</svg>';
  }

  window.mfRuta = { nums: nums, svg: svg, colores: COL };
})();
