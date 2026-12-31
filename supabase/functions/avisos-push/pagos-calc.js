// Copia de pagos-calc.js para el servidor (mismo cálculo de recibos que la app). No editar aquí: se regenera desde ../../../pagos-calc.js
const window = {};
// Magilu Finance · Pagos — cálculo de recibos y financiaciones (lo usan pagos.html e Inicio)
// Todo sale de lo que apuntas a mano en debts y fixed_expenses: día de cobro, importe y cuenta.
// Las fechas son 'YYYY-MM-DD'. Un día 31 en un mes de 30 cae en el último día del mes.
(function () {
  'use strict';
  var PASO = { mensual: 1, bimestral: 2, trimestral: 3, semestral: 6, anual: 12 };
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(y, m, d) { var ult = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return y + '-' + p2(m + 1) + '-' + p2(Math.min(d, ult)); }
  function parts(iso) { return { y: +iso.slice(0, 4), m: +iso.slice(5, 7) - 1, d: +iso.slice(8, 10) }; }
  function addMonths(iso, n, day) { var p = parts(iso), t = p.y * 12 + p.m + n; return ymd(Math.floor(t / 12), t % 12, day || p.d); }
  function addDays(iso, n) { var x = new Date(iso + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
  function num(v) { var n = parseFloat(v); return isFinite(n) ? n : 0; }
  // Primera fecha >= desde que cae en ese día del mes
  function proximoDia(desde, day) { var p = parts(desde), f = ymd(p.y, p.m, day); return f >= desde ? f : addMonths(ymd(p.y, p.m, 1), 1, day); }

  // Estado de una financiación a día de hoy
  function financiacion(d, hoy) {
    var cuota = num(d.monthly_payment), day = d.charge_day || (d.first_payment_date ? parts(d.first_payment_date).d : null);
    var r = { id: d.id, cuota: cuota, dia: day, total: null, pagadas: null, quedan: null, pct: null, porPagar: null, pagado: null, importeTotal: null, proximo: null, fin: d.end_date || null, terminada: false, fechas: [] };
    if (d.total_installments && d.first_payment_date) {
      var n = d.total_installments, pag = 0, i;
      for (i = 0; i < n; i++) { if (addMonths(d.first_payment_date, i, day) <= hoy) pag++; else break; }
      // «<= hoy» cuenta la cuota de hoy como pagada
      r.total = n; r.pagadas = pag; r.quedan = n - pag; r.pct = pag / n;
      r.pagado = pag * cuota; r.porPagar = (n - pag) * cuota; r.importeTotal = n * cuota;
      r.fin = addMonths(d.first_payment_date, n - 1, day);
      for (i = pag; i < n; i++) r.fechas.push(addMonths(d.first_payment_date, i, day));
    } else {
      var saldo = d.current_balance == null ? null : num(d.current_balance), orig = d.original_amount == null ? null : num(d.original_amount);
      if (day && d.end_date) {
        var f = proximoDia(addDays(hoy, 1), day);
        while (f <= d.end_date && r.fechas.length < 600) { r.fechas.push(f); f = addMonths(f, 1, day); }
        r.quedan = r.fechas.length;
      } else if (day && !d.end_date) {
        // Sin fecha de fin (tarjetas, pólizas): se cobra todos los meses
        var g = proximoDia(addDays(hoy, 1), day);
        for (var k = 0; k < 24; k++) { r.fechas.push(g); g = addMonths(g, 1, day); }
      }
      r.porPagar = saldo != null ? saldo : (r.quedan != null ? r.quedan * cuota : null);
      if (orig && saldo != null && orig > 0) { r.importeTotal = orig; r.pagado = Math.max(0, orig - saldo); r.pct = Math.min(1, r.pagado / orig); }
    }
    r.proximo = r.fechas[0] || null;
    r.terminada = (r.total != null && r.quedan === 0) || (!!d.end_date && d.end_date < hoy && !(d.total_installments && d.first_payment_date));
    if (r.terminada) { r.fechas = []; r.proximo = null; }
    return r;
  }

  // Fechas de cargo de un recibo dentro de [desde, hasta]
  function fechasRecibo(x, desde, hasta) {
    var out = [], paso = PASO[x.periodicity] || 1, f;
    if (paso === 1) {
      var day = x.charge_day || (x.next_date ? parts(x.next_date).d : null); if (!day) return out;
      f = proximoDia(desde, day);
      while (f <= hasta) { out.push(f); f = addMonths(f, 1, day); }
    } else {
      if (!x.next_date) return out;
      var d0 = x.charge_day || parts(x.next_date).d; f = x.next_date;
      for (var i = 0; f < desde && i < 400; i++) f = addMonths(f, paso, d0);
      while (f <= hasta) { out.push(f); f = addMonths(f, paso, d0); }
    }
    return out;
  }

  // Todos los cargos de los próximos «dias» días (hoy incluido), ordenados por fecha
  function eventos(debts, fixed, hoy, dias) {
    var hasta = addDays(hoy, dias), ev = [];
    (debts || []).forEach(function (d) {
      var f = financiacion(d, addDays(hoy, -1));   // la cuota de hoy todavía cuenta como pendiente
      f.fechas.forEach(function (x) { if (x >= hoy && x <= hasta) ev.push({ fecha: x, importe: f.cuota, concepto: d.creditor, cuenta: d.account_id || null, tipo: 'financiacion', id: d.id }); });
    });
    (fixed || []).forEach(function (x) {
      if (x.is_active === false) return;
      var imp = x.charge_amount != null ? num(x.charge_amount) : num(x.monthly_amount);
      fechasRecibo(x, hoy, hasta).forEach(function (f) { ev.push({ fecha: f, importe: imp, concepto: x.concept, cuenta: x.account_id || null, tipo: 'recibo', id: x.id }); });
    });
    ev.sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : b.importe - a.importe; });
    return ev;
  }

  // Lo que hace falta en cada cuenta y si el saldo apuntado llega
  function porCuenta(ev, accounts, hoy) {
    var en7 = addDays(hoy, 7), map = {}, orden = [];
    ev.forEach(function (e) {
      var k = e.cuenta || '-';
      if (!map[k]) { map[k] = { id: e.cuenta, cuenta: null, n7: 0, n30: 0, ev: [], falta: null }; orden.push(k); }
      var c = map[k]; c.ev.push(e); c.n30 += e.importe; if (e.fecha <= en7) c.n7 += e.importe;
    });
    (accounts || []).forEach(function (a) { if (map[a.id]) map[a.id].cuenta = a; });
    return orden.map(function (k) {
      var c = map[k];
      if (c.cuenta) {
        var a = c.cuenta, disp = a.kind === 'poliza' ? num(a.credit_limit) + num(a.balance) : num(a.balance), acum = 0;
        c.disponible = disp;
        for (var i = 0; i < c.ev.length; i++) { acum += c.ev[i].importe; if (acum > disp + 0.005) { c.falta = { fecha: c.ev[i].fecha, importe: acum - disp }; break; } }
        if (c.falta) c.faltaTotal = c.n30 - disp;
      }
      return c;
    }).sort(function (a, b) { return (b.falta ? 1 : 0) - (a.falta ? 1 : 0) || b.n30 - a.n30; });
  }

  window.mfPagos = { eventos: eventos, porCuenta: porCuenta, financiacion: financiacion, addDays: addDays, addMonths: addMonths, PASO: PASO };
})();
export default window.mfPagos;
