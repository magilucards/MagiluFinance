// Magilu LAB · datos de prueba y simulación de la base de datos
// Se usa con lab/demo-backend.js. Todo es ficticio y vive en el navegador.
// Holded NO funciona en la demo: sus funciones devuelven un aviso. Todo lo demás es ficticio y funcional.
(function () {
  'use strict';

  // ---------- utilidades ----------
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function today() { return ymd(new Date()); }
  function addDays(s, n) { var d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return ymd(d); }
  function diffDays(a, b) { return Math.round((new Date(a + 'T12:00:00') - new Date(b + 'T12:00:00')) / 86400000); }
  function r2(x) { return Math.round((+x || 0) * 100) / 100; }
  function num(x) { return +x || 0; }
  function mulberry(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function fakeHash(str) {   // 64 hex (no criptográfico: solo para la demo)
    var out = '';
    for (var k = 0; k < 8; k++) {
      var h = 0x811c9dc5 ^ (k * 0x9e3779b1);
      for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
      out += ('0000000' + (h >>> 0).toString(16)).slice(-8);
    }
    return out;
  }
  function E(message, code, status) { return { message: message, code: code || 'P0001', details: null, hint: null, status: status }; }
  function isTarjeta(code) { var c = String(code || '').toUpperCase(); return c.indexOf('MGE') === 0 || c.indexOf('MGI') === 0 || c.indexOf('NAVI') === 0; }
  function reRate(v) { v = num(v); return v === 21 ? 0.052 : v === 10 ? 0.014 : v === 4 ? 0.005 : 0; }
  function byId(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  function sold(l) { return num(l.qty_delivered) - num(l.qty_remaining); }

  // ---------- vista v_deposit_totals ----------
  function depositTotals(db, d) {
    var c = byId(db.clients || [], d.client_id) || {};
    var lines = (db.deposit_lines || []).filter(function (l) { return l.deposit_id === d.id; });
    var hasRe = d.client_has_re != null ? !!d.client_has_re : c.vat_regime === 'recargo_equivalencia';
    var isB = (d.regime || 'A') === 'B';
    var t = { n_lines: lines.length, units_delivered: 0, units_sold: 0, importe_counted: 0, valor_deposito: 0, base: 0, iva: 0, re: 0 };
    lines.forEach(function (l) {
      var qd = num(l.qty_delivered), pr = num(l.unit_price), vat = l.vat_rate == null ? 21 : num(l.vat_rate);
      t.units_delivered += qd;
      t.valor_deposito += qd * pr;
      if (l.qty_remaining != null) { t.units_sold += qd - num(l.qty_remaining); t.importe_counted += (qd - num(l.qty_remaining)) * pr; }
      var b = (qd - num(l.qty_remaining)) * pr;
      t.base += b;
      if (!isB) { t.iva += b * vat / 100; if (hasRe) t.re += b * reRate(vat); }
    });
    var pc = (db.pending_collections || []).filter(function (p) { return p.deposit_id === d.id; })[0];
    var row = {};
    ['id', 'user_id', 'client_id', 'location_id', 'delivery_date', 'recount_date', 'invoice_date', 'status', 'regime', 'client_has_re',
      'payment_method', 'deposit_number', 'holded_invoice_id', 'holded_invoice_status', 'notes', 'client_note', 'created_at', 'updated_at']
      .forEach(function (k) { row[k] = d[k] === undefined ? null : d[k]; });
    row.dia = d.recount_date || d.invoice_date || d.delivery_date;
    row.has_re = hasRe;
    Object.keys(t).forEach(function (k) { row[k] = t[k]; });
    row.total = t.base + t.iva + t.re;
    row.collection_status = pc ? pc.status : null;
    row.created_by = d.created_by || null; row.recontado_por = d.recontado_por || null; row.facturado_por = d.facturado_por || null;
    return row;
  }
  function viewTotals(db) { return (db.deposits || []).map(function (d) { return depositTotals(db, d); }); }

  // ---------- recalc_daily_record ----------
  function recalcDaily(db, date, user) {
    var a = 0, b = 0;
    (db.deposits || []).forEach(function (d) {
      if (d.status !== 'facturado' || d.invoice_date !== date) return;
      var c = byId(db.clients || [], d.client_id) || {};
      var hasRe = d.client_has_re != null ? !!d.client_has_re : c.vat_regime === 'recargo_equivalencia';
      (db.deposit_lines || []).forEach(function (l) {
        if (l.deposit_id !== d.id) return;
        var base = sold(l) * num(l.unit_price), vat = l.vat_rate == null ? 21 : num(l.vat_rate);
        if (d.regime === 'A') a += base * (1 + vat / 100 + (hasRe ? reRate(vat) : 0));
        else if (d.regime === 'B') b += base;
      });
    });
    a = r2(a); b = r2(b);
    var recs = db.daily_records || (db.daily_records = []);
    var ex = recs.filter(function (r) { return r.record_date === date; })[0];
    if (!ex && a === 0 && b === 0) return { record_date: date, invoiced_a: 0, invoiced_b: 0, action: 'none' };
    if (ex) { ex.invoiced_a = a; ex.invoiced_b = b; ex.updated_at = new Date().toISOString(); return { record_date: date, invoiced_a: a, invoiced_b: b, action: 'updated' }; }
    recs.push({ id: uid(), user_id: user.id, record_date: date, invoiced_a: a, invoiced_b: b, collected_a: 0, collected_b: 0, notes: null, cash_account_id: null, cash_movement_id: null, created_at: new Date().toISOString() });
    return { record_date: date, invoiced_a: a, invoiced_b: b, action: 'created' };
  }

  // ---------- instantánea para firmas ----------
  function snapshot(db, d, moment) {
    var c = byId(db.clients || [], d.client_id) || {};
    var loc = d.location_id ? byId(db.client_locations || [], d.location_id) : null;
    var lines = (db.deposit_lines || []).filter(function (l) { return l.deposit_id === d.id; })
      .sort(function (x, y) { return num(x.sort_order) - num(y.sort_order) || String(x.product_code).localeCompare(String(y.product_code)); });
    return {
      deposito: d.deposit_number, momento: moment, fecha_entrega: d.delivery_date, fecha_recuento: d.recount_date,
      cliente: { razon_social: c.legal_name || null, nif: c.nif || null, nombre_comercial: c.commercial_name || null },
      tienda: loc ? { nombre: loc.name, direccion: loc.address, poblacion: loc.city, cp: loc.postal_code } : null,
      nota_cliente: d.client_note || null,
      lineas: lines.map(function (l) {
        return { codigo: l.product_code, producto: l.product_name, entregadas: num(l.qty_delivered),
          quedan: l.qty_remaining == null ? null : num(l.qty_remaining),
          vendidas: l.qty_remaining == null ? null : sold(l), precio: num(l.unit_price), iva: l.vat_rate == null ? 21 : num(l.vat_rate) };
      })
    };
  }

  var uid = function () {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
  };
  var PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

  // ---------- datos iniciales (100% ficticios, ~12 meses de historia) ----------
  function seed(o) {
    var U = o.user.id, rnd = mulberry(20261101), T = today(), now = new Date().toISOString();
    function pick(a) { return a[Math.floor(rnd() * a.length)]; }
    function ri(a, b) { return a + Math.floor(rnd() * (b - a + 1)); }
    function chance(p) { return rnd() < p; }
    function month(s) { return new Date(s + 'T12:00:00').getMonth(); }   // 0-11
    function isXmas(s) { var m = month(s), d = +s.slice(8, 10); return (m === 9 && d >= 10) || m === 10 || (m === 11 && d <= 20); }
    var db = { settings: [], products: [], clients: [], client_locations: [], deposits: [], deposit_lines: [], deposit_signatures: [],
      pending_collections: [], accounts: [], movements: [], daily_records: [], expenses: [],
      debts: [], fixed_expenses: [], editable_data: [], app_spaces: [], app_members: [], colab_pagos: [] };

    db.settings.push({ id: uid(), user_id: U, margin_brut_pct: 62, target_monthly_salary: 2400, working_days_month: 22,
      company_legal_name: 'Magilu Demo S.L.', company_cif: 'B00000000', creditor_iban: 'ES0000000000000000000000',
      creditor_bic: 'DEMOESXXXXX', creditor_sepa_id: 'ES00ZZZB00000000', next_deposit_number: 1, created_at: now });

    // ---- Catálogo ----
    var P = [
      ['MGE-STD', 'Tarjeta Magilu estándar', 2.95, 0.55, null, 9],
      ['MGE-STD-AMOR', 'Tarjeta estándar · Amor', 2.95, 0.55, 'MGE-STD', 6],
      ['MGE-STD-CUMPLE', 'Tarjeta estándar · Cumpleaños', 2.95, 0.55, 'MGE-STD', 10],
      ['MGE-STD-BEBE', 'Tarjeta estándar · Bebé', 2.95, 0.55, 'MGE-STD', 4],
      ['MGE-STD-BODA', 'Tarjeta estándar · Boda', 2.95, 0.58, 'MGE-STD', 3],
      ['MGE-STD-GRACIAS', 'Tarjeta estándar · Gracias', 2.95, 0.55, 'MGE-STD', 3],
      ['MGE-NEW', 'Tarjeta Magilu novedad', 3.50, 0.70, null, 7],
      ['MGE-PREM', 'Tarjeta Magilu premium', 4.95, 1.05, null, 4],
      ['MGI-STD', 'Tarjeta infantil', 2.50, 0.45, null, 7],
      ['MGI-PREM', 'Tarjeta infantil con pegatinas', 3.25, 0.70, null, 3],
      ['NAVI-STD', 'Tarjeta Navidad', 2.95, 0.50, null, 0],
      ['NAVI-PREM', 'Tarjeta Navidad premium', 4.50, 0.95, null, 0],
      ['NAVI-MINI', 'Mini tarjeta Navidad', 1.75, 0.30, null, 0],
      ['MAXI-01', 'Tarjeta maxi', 6.95, 1.60, null, 2],
      ['MINI-01', 'Mini tarjeta regalo', 1.50, 0.25, null, 4],
      ['LLAV-01', 'Llavero mariposa', 4.95, 1.20, null, 3],
      ['LLAV-02', 'Llavero corazón', 4.95, 1.15, null, 2],
      ['IMAN-01', 'Imán Magilu', 3.50, 0.80, null, 2],
      ['ETIQ-01', 'Etiquetas regalo (pack)', 1.95, 0.35, null, 4],
      ['MPT-01', 'Marcapáginas', 1.80, 0.30, null, 3],
      ['CU-01', 'Cuaderno (descatalogado)', 3.90, 1.10, null, 0]
    ];
    var weight = {};
    P.forEach(function (p) {
      weight[p[0]] = p[5];
      db.products.push({ id: uid(), user_id: U, code: p[0], name: p[1], current_price: p[2], current_cost: p[3], reference_cost: p[3],
        parent_code: p[4], vat_rate: 21, notes: p[0] === 'MGE-NEW' ? 'Colección otoño (demo)' : null, is_active: p[0] !== 'CU-01', created_at: now });
    });
    var prodByCode = {}; db.products.forEach(function (p) { prodByCode[p.code] = p; });
    var normal = db.products.filter(function (p) { return p.is_active && weight[p.code] > 0; });
    var xmas = ['NAVI-STD', 'NAVI-PREM', 'NAVI-MINI'].map(function (c) { return prodByCode[c]; });
    function wpick(list) {
      var tot = list.reduce(function (s, p) { return s + (weight[p.code] || 1); }, 0), x = rnd() * tot;
      for (var i = 0; i < list.length; i++) { x -= (weight[list[i].code] || 1); if (x <= 0) return list[i]; }
      return list[list.length - 1];
    }

    // ---- Contactos ficticios ----
    // [nif, razón social, nombre comercial, ciudad, régimen IVA, forma de pago, nº tiendas, exige firma, días entre visitas]
    var C = [
      ['B00000001', 'Papelería La Mariposa S.L.', 'Papelería La Mariposa', 'Alicante', 'recargo_equivalencia', 'remesa_sepa', 1, false, 21],
      ['00000002T', 'Ana Ejemplo Pérez', 'Estanco Nº 7', 'Benidorm', 'recargo_equivalencia', 'efectivo', 0, false, 28],
      ['B00000003', 'Librería Rosa S.L.', 'Librería Rosa', 'Elche', 'general', 'transferencia', 0, false, 30],
      ['00000004R', 'Luis Demo García', 'Floristería Pétalo', 'Alicante', 'recargo_equivalencia', 'bizum', 0, false, 35],
      ['00000005W', 'Marta Prueba Ruiz', 'Bazar Las Palmeras', 'Torrevieja', 'recargo_equivalencia', 'efectivo', 0, false, 28],
      ['00000006A', 'Kiosko Central C.B.', 'Kiosko Central', 'San Vicente del Raspeig', 'recargo_equivalencia', 'tarjeta', 0, false, 21],
      ['B00000007', 'Regalos Luna S.L.', 'Regalos Luna', 'Alicante', 'general', 'remesa_sepa', 2, true, 21],
      ['00000008G', 'Pedro Muestra López', 'Papelería El Lápiz', 'Villena', 'recargo_equivalencia', 'transferencia', 0, false, 35],
      ['B00000009', 'Farmacia Demo S.L.', 'Farmacia Demo', 'Elda', 'general', 'tarjeta', 0, false, 42],
      ['B00000012', 'Regalos Mediterráneo S.L.', 'Regalos Mediterráneo', 'Dénia', 'general', 'remesa_sepa', 3, true, 21],
      ['00000013Y', 'Lucía Ficticia Martín', 'Papelería Arcoíris', 'Altea', 'recargo_equivalencia', 'bizum', 0, false, 28],
      ['00000014F', 'Jorge Inventado Sanz', 'Estanco La Plaza', 'Orihuela', 'recargo_equivalencia', 'efectivo', 0, false, 30],
      ['B00000015', 'Librería El Faro S.L.', 'Librería El Faro', 'Santa Pola', 'general', 'transferencia', 0, false, 35],
      ['00000016P', 'Carmen Simulada Ortiz', 'Kiosko del Puerto', 'Alicante', 'recargo_equivalencia', 'efectivo', 0, false, 21],
      ['00000017D', 'Raúl Ejemplar Vidal', 'Floristería Jazmín', 'Elche', 'recargo_equivalencia', 'tarjeta', 0, false, 42],
      ['00000018X', 'Elena Supuesta Gil', 'Estanco Nº 3', 'Petrer', 'recargo_equivalencia', 'efectivo', 0, false, 28],
      ['B00000019', 'Bazar Oriente Demo S.L.', 'Bazar Oriente', 'Novelda', 'recargo_equivalencia', 'efectivo', 0, false, 35],
      ['B00000020', 'Cuentacuentos Librería S.L.', 'Librería Cuentacuentos', 'Alicante', 'general', 'remesa_sepa', 1, false, 28],
      ['00000021B', 'Sergio Figurado Mora', 'Papelería Garabato', 'Jávea', 'recargo_equivalencia', 'bizum', 0, false, 30],
      ['B00000022', 'Nube Rosa Regalos S.L.', 'Regalos Nube Rosa', 'Calpe', 'general', 'remesa_sepa', 1, true, 28],
      ['00000023N', 'Rosa Imaginaria Cano', 'Estanco Avenida', 'Alcoy', 'recargo_equivalencia', 'efectivo', 0, false, 35],
      ['00000024J', 'Tomás Ejemplo Ruiz', 'Papelería Tinta', 'Elche', 'recargo_equivalencia', 'pagare', 0, false, 42],
      ['00000025Z', 'Pilar Ficticia León', 'Mercería Hilo Fino', 'San Vicente del Raspeig', 'recargo_equivalencia', 'efectivo', 0, false, 42],
      ['B00000026', 'Droguería Brillo S.L.', 'Droguería Brillo', 'Benidorm', 'general', 'transferencia', 0, false, 35],
      ['00000011M', 'Cliente Antiguo S.C.', 'Tienda cerrada', 'Alcoy', 'recargo_equivalencia', 'efectivo', 0, false, 35],
      ['B00000010', 'Imprenta Ficticia S.L.', 'Imprenta Ficticia', 'Alicante', 'general', 'transferencia', 0, false, 0],
      ['B00000027', 'Cartonajes Demo S.L.', 'Cartonajes Demo', 'Ibi', 'general', 'transferencia', 0, false, 0]
    ];
    var STREETS = ['Calle Mayor', 'Av. de la Constitución', 'Calle San Vicente', 'Plaza de España', 'Calle del Mar', 'Av. Alfonso X', 'Calle Gabriel Miró', 'Paseo Marítimo', 'Calle Castaños', 'Av. Maisonnave'];
    var LOCNAMES = { 'Regalos Luna': ['Centro', 'Playa'], 'Regalos Mediterráneo': ['Puerto', 'Casco antiguo', 'Centro comercial'], 'Papelería La Mariposa': ['Tienda principal'], 'Librería Cuentacuentos': ['Tienda principal'], 'Regalos Nube Rosa': ['Paseo'] };
    var clientsMeta = [];
    C.forEach(function (c, i) {
      var sepa = c[5] === 'remesa_sepa';
      var iban = sepa || chance(0.25) ? 'ES9121000418450200' + ('000000' + (51300 + i * 7)).slice(-6) : null;
      var supplier = c[8] === 0, inactive = c[2] === 'Tienda cerrada';
      var cp = '03' + ('00' + (100 + i * 17) % 1000).slice(-3);
      var row = { id: uid(), user_id: U, nif: c[0], legal_name: c[1], commercial_name: c[2],
        email: c[2].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '') + '@ejemplo.test',
        phone: '6' + ('00000000' + (10000000 + i * 1234567) % 100000000).slice(-8).replace(/(\d{2})(\d{3})(\d{3})/, '$1 $2 $3'),
        address: pick(STREETS) + ', ' + ri(1, 90), city: c[3], postal_code: cp, province: 'Alicante', country: 'ES',
        iban: iban, iban_last4: iban ? iban.slice(-4) : null, bic: iban ? 'CAIXESBBXXX' : null,
        sepa_mandate_ref: iban ? 'MGL-DEMO-' + pad(i + 1) : null, sepa_mandate_date: iban ? addDays(T, -ri(200, 400)) : null, sepa_seq_type: iban ? 'RCUR' : null,
        vat_regime: c[4], payment_method: c[5],
        internal_notes: c[2] === 'Bazar Las Palmeras' ? 'MIXTO: parte en B (demo)' : (c[2] === 'Papelería Tinta' ? 'Paga con pagaré a 30 días' : null),
        is_client: !supplier, is_supplier: supplier, is_active: !inactive, requires_signature: c[7], created_at: addDays(T, -400) + 'T09:00:00.000Z', updated_at: now };
      db.clients.push(row);
      var locs = (LOCNAMES[c[2]] || []).map(function (n) {
        var l = { id: uid(), user_id: U, client_id: row.id, name: n, address: pick(STREETS) + ', ' + ri(1, 90), city: c[3], postal_code: cp, is_active: true, created_at: row.created_at, updated_at: row.created_at };
        db.client_locations.push(l); return l;
      });
      if (c[2] === 'Regalos Mediterráneo') db.client_locations.push({ id: uid(), user_id: U, client_id: row.id, name: 'Antigua tienda (cerrada)', address: 'Calle Vieja, 2', city: c[3], postal_code: cp, is_active: false, created_at: row.created_at, updated_at: now });
      // surtido habitual de la tienda
      var mix = []; while (mix.length < ri(3, 6)) { var pp = wpick(normal); if (mix.indexOf(pp) < 0) mix.push(pp); }
      clientsMeta.push({ row: row, every: c[8], locs: locs, mix: mix, inactive: inactive, supplier: supplier });
    });

    // ---- Cuentas ----
    var A = [
      ['Cuenta principal', 'Banco Demo', '1234', 'operativa', 9184.62, null],
      ['Cuenta cobros TPV', 'Banco Ejemplo', '5678', 'operativa', 1742.30, null],
      ['Póliza de crédito', 'Banco Demo', '9012', 'poliza', -4250, 15000],
      ['Póliza circulante', 'Banco Ejemplo', '4321', 'poliza', -1200, 6000],
      ['Reserva Hacienda', 'Banco Demo', '3456', 'hacienda', 2310, null],
      ['Colchón', 'Banco Ejemplo', '7890', 'colchon', 3500, null],
      ['Caja efectivo', '', '', 'efectivo', 412.80, null]
    ];
    A.forEach(function (a, i) {
      db.accounts.push({ id: uid(), user_id: U, label: a[0], bank: a[1], last4: a[2], account_type: 'Cuenta corriente', kind: a[3],
        balance: a[4], credit_limit: a[5], sort_order: i + 1, created_at: addDays(T, -400) + 'T09:00:00.000Z', updated_at: now });
    });
    var acc = db.accounts;

    // ---- Visitas: cada visita liquida el depósito anterior y deja uno nuevo ----
    var visits = [];
    clientsMeta.forEach(function (m, ci) {
      if (m.supplier) return;
      var start = addDays(T, -ri(330, 365)), end = m.inactive ? addDays(T, -ri(150, 170)) : T;
      var d = start, prev = null, k = 0;
      while (d <= end) {
        visits.push({ m: m, date: d, prevIdx: prev });
        prev = visits.length - 1; k++;
        var step = m.every + ri(-5, 6);
        if (isXmas(d)) step = Math.max(12, Math.round(step * 0.6));   // en campaña se visita más
        d = addDays(d, step);
      }
      // varias tiendas liquidan hoy, para que el mes en curso tenga datos
      if (!m.inactive && ci % 4 === 1 && visits[prev].date < T && diffDays(T, visits[prev].date) >= 10) {
        visits.push({ m: m, date: T, prevIdx: prev });
      }
    });
    // numeración por orden de entrega
    var order = visits.map(function (v, i) { return i; }).sort(function (a, b) { return visits[a].date < visits[b].date ? -1 : visits[a].date > visits[b].date ? 1 : a - b; });
    var depOf = {};
    order.forEach(function (vi, n) {
      var v = visits[vi], m = v.m, c = m.row;
      var loc = m.locs.length ? m.locs[n % m.locs.length] : null;
      var d = { id: uid(), user_id: U, client_id: c.id, location_id: loc ? loc.id : null,
        delivery_date: v.date, recount_date: null, invoice_date: null, status: 'abierto', regime: null, client_has_re: null,
        payment_method: null, deposit_number: 1 + n, holded_invoice_id: null, holded_invoice_status: null,
        notes: chance(0.08) ? pick(['Escaparate pequeño: poner pocas', 'Preguntan por más infantiles', 'La encargada prefiere los martes']) : null,
        client_note: chance(0.12) ? pick(['Reponer sobre todo cumpleaños', 'Dejar más de Navidad la próxima vez', 'Cambiar las de boda por bebé']) : null,
        created_at: v.date + 'T09:' + pad(n % 60) + ':00.000Z', updated_at: v.date + 'T09:' + pad(n % 60) + ':00.000Z' };
      depOf[vi] = d;
      db.deposits.push(d);
      var items = m.mix.slice();
      if (isXmas(v.date)) items = items.concat(xmas.slice(0, ri(2, 3)));
      if (chance(0.25)) { var extra = wpick(normal); if (items.indexOf(extra) < 0) items.push(extra); }
      items.forEach(function (p, j) {
        var base = pick([20, 24, 30, 36, 40, 50, 60]);
        if (p.code.indexOf('MGE-STD') === 0 || p.code === 'NAVI-STD') base = pick([40, 50, 60, 80, 100, 120]);
        db.deposit_lines.push({ id: uid(), user_id: U, deposit_id: d.id, product_id: p.id, product_code: p.code, product_name: p.name,
          qty_delivered: base, qty_remaining: null, unit_price: p.current_price, unit_cost: p.current_cost, vat_rate: p.vat_rate,
          sort_order: j + 1, created_at: d.created_at, updated_at: d.created_at });
      });
    });
    // liquidar (recontar) el depósito anterior en cada visita
    var invN = 0;
    visits.forEach(function (v, vi) {
      if (v.prevIdx == null) return;
      var d = depOf[v.prevIdx], c = v.m.row;
      d.recount_date = v.date;
      var xm = isXmas(d.delivery_date);
      db.deposit_lines.forEach(function (l) {
        if (l.deposit_id !== d.id) return;
        var sellRate = (l.product_code.indexOf('NAVI') === 0 ? 0.55 + rnd() * 0.4 : 0.30 + rnd() * 0.45) * (xm ? 1.15 : 1);
        l.qty_remaining = Math.max(0, Math.round(l.qty_delivered * (1 - Math.min(0.97, sellRate))));
      });
      var mixed = /MIXTO/.test(c.internal_notes || '');
      d.regime = (mixed && chance(0.5)) || (c.payment_method === 'efectivo' && chance(0.12)) ? 'B' : 'A';
      var pm = c.payment_method === 'remesa_sepa' ? 'remesa' : c.payment_method;
      d.payment_method = d.regime === 'B' ? 'efectivo' : pm;
      if (d.regime === 'A' && diffDays(T, d.recount_date) > 4) {
        invN++;
        d.status = 'facturado'; d.invoice_date = d.recount_date;
        d.holded_invoice_id = 'demo-F' + d.recount_date.slice(2, 4) + ('0000' + invN).slice(-4); d.holded_invoice_status = 'emitida';
      } else d.status = 'recontado';
      d.updated_at = v.date + 'T10:00:00.000Z';
    });

    // ---- Cobros ----
    db.deposits.forEach(function (d) {
      if (d.status === 'abierto') return;
      var t = depositTotals(db, d);
      if (t.total <= 0) return;
      var inv = d.invoice_date || d.recount_date, age = diffDays(T, inv);
      var pm = d.payment_method, immediate = ['efectivo', 'tarjeta', 'bizum'].indexOf(pm) >= 0;
      var st, coll = null, exported = null, ref = null;
      if (immediate) { st = 'cobrado'; coll = inv; }
      else if (pm === 'remesa') {
        if (age > 8) { exported = addDays(inv, 5) + 'T08:00:00.000Z'; ref = 'REMESA-DEMO-' + addDays(inv, 5).replace(/-/g, ''); }
        if (age > 12) { st = 'cobrado'; coll = addDays(inv, 12); } else st = 'pendiente';
      } else if (pm === 'pagare') { if (age > 32) { st = 'cobrado'; coll = addDays(inv, 30); } else st = 'pendiente'; }
      else { if (age > 25 && chance(0.88)) { st = 'cobrado'; coll = addDays(inv, ri(8, 25)); } else st = 'pendiente'; }
      if (!immediate && age > 20 && chance(0.04)) { st = 'incidencia'; coll = null; }
      var c = byId(db.clients, d.client_id);
      db.pending_collections.push({ id: uid(), user_id: U, deposit_id: d.id, daily_record_id: null, invoice_date: inv,
        expected_date: immediate ? inv : addDays(inv, pm === 'remesa' ? 12 : 30), amount: r2(t.total), regime: d.regime || 'A', payment_method: pm,
        client_name: c.commercial_name || c.legal_name, status: st,
        notes: st === 'incidencia' ? pick(['Recibo devuelto por el banco (demo)', 'Cliente pide revisar unidades (demo)']) : null,
        collected_date: coll, collected_account_id: coll ? (pm === 'efectivo' ? acc[6].id : (pm === 'tarjeta' ? acc[1].id : acc[0].id)) : null,
        collected_movement_id: null, remesa_exported_at: exported, remesa_file_ref: ref, created_at: inv + 'T18:00:00.000Z' });
    });

    // ---- Registros diarios (desde lo facturado) ----
    var dias = {};
    db.deposits.forEach(function (d) { if (d.status === 'facturado') dias[d.invoice_date] = 1; });
    Object.keys(dias).forEach(function (dia) { recalcDaily(db, dia, o.user); });
    db.daily_records.forEach(function (r) {
      // lo cobrado ese día: efectivo/tarjeta/bizum del día (A y B)
      var a = 0, b = 0;
      db.pending_collections.forEach(function (p) { if (p.collected_date === r.record_date && p.status === 'cobrado') { if (p.regime === 'B') b += num(p.amount); else a += num(p.amount); } });
      r.collected_a = r2(a); r.collected_b = r2(b);
    });
    // días con ventas solo en B (sin factura)
    db.deposits.forEach(function (d) {
      if (d.regime !== 'B' || !d.recount_date) return;
      var r = db.daily_records.filter(function (x) { return x.record_date === d.recount_date; })[0];
      var t = depositTotals(db, d);
      if (!r) { r = { id: uid(), user_id: U, record_date: d.recount_date, invoiced_a: 0, invoiced_b: 0, collected_a: 0, collected_b: 0, notes: null, cash_account_id: null, cash_movement_id: null, created_at: now }; db.daily_records.push(r); }
      r.invoiced_b = r2(num(r.invoiced_b) + t.total); r.collected_b = r2(num(r.collected_b) + t.total);
    });

    // ---- Firmas (clientes que las exigen) ----
    db.deposits.forEach(function (d) {
      var c = byId(db.clients, d.client_id);
      if (!c.requires_signature) return;
      var ms = d.recount_date ? ['entrega', 'recuento'] : ['entrega'];
      ms.forEach(function (mo) {
        var snap = snapshot(db, d, mo);
        db.deposit_signatures.push({ id: uid(), user_id: U, deposit_id: d.id, moment: mo, signer_name: pick(['Encargada (demo)', 'Laura Demo', 'Marcos Ejemplo', 'Dependienta (demo)']),
          signature_png: PNG, content_snapshot: snap, content_hash: fakeHash(JSON.stringify(snap)), device_info: 'demo',
          signed_at: (mo === 'entrega' ? d.delivery_date : d.recount_date) + 'T10:' + pad(ri(0, 59)) + ':00.000Z', voided_at: null, void_reason: null, created_at: now });
      });
    });
    // una firma anulada y vuelta a firmar (para ver el historial)
    var sg = db.deposit_signatures.filter(function (s) { return s.moment === 'recuento'; })[3];
    if (sg) {
      db.deposit_signatures.push(Object.assign({}, sg, { id: uid(), voided_at: sg.signed_at, void_reason: 'Unidades mal contadas (demo)', signer_name: 'Laura Demo' }));
    }

    // ---- Gastos de ruta (todo el año) ----
    for (var w = 0; w < 52; w++) {
      var wk = addDays(T, -w * 7);
      db.expenses.push({ id: uid(), user_id: U, expense_date: addDays(wk, -ri(0, 2)), concept: 'Gasoil', amount: r2(48 + rnd() * 32), notes: null, created_at: wk + 'T19:00:00.000Z' });
      if (chance(0.6)) db.expenses.push({ id: uid(), user_id: U, expense_date: addDays(wk, -ri(0, 4)), concept: 'Peajes', amount: r2(4 + rnd() * 14), notes: null, created_at: wk + 'T19:05:00.000Z' });
      if (chance(0.7)) db.expenses.push({ id: uid(), user_id: U, expense_date: addDays(wk, -ri(0, 4)), concept: 'Parking', amount: r2(2 + rnd() * 9), notes: null, created_at: wk + 'T19:10:00.000Z' });
      if (chance(0.5)) db.expenses.push({ id: uid(), user_id: U, expense_date: addDays(wk, -ri(0, 4)), concept: 'Comida', amount: r2(9 + rnd() * 13), notes: null, created_at: wk + 'T19:15:00.000Z' });
      if (w % 4 === 0) db.expenses.push({ id: uid(), user_id: U, expense_date: addDays(wk, -ri(0, 6)), concept: 'Material', amount: r2(15 + rnd() * 55), notes: 'Sobres y expositores (demo)', created_at: wk + 'T19:20:00.000Z' });
      if (chance(0.15)) db.expenses.push({ id: uid(), user_id: U, expense_date: addDays(wk, -ri(0, 6)), concept: 'Otros', amount: r2(5 + rnd() * 30), notes: null, created_at: wk + 'T19:25:00.000Z' });
    }
    db.expenses = db.expenses.filter(function (e) { return e.expense_date <= T; });

    // ---- Movimientos (todo el año) ----
    function mov(dt, type, o_, d_, amount, concept) {
      db.movements.push({ id: uid(), user_id: U, mov_date: dt, mov_type: type, origin_account_id: o_ == null ? null : acc[o_].id,
        dest_account_id: d_ == null ? null : acc[d_].id, amount: r2(amount), concept: concept, created_at: dt + 'T12:' + pad(db.movements.length % 60) + ':00.000Z' });
    }
    for (var mth = 0; mth < 12; mth++) {
      var base = new Date(T + 'T12:00:00'); base.setDate(1); base.setMonth(base.getMonth() - mth); var m0 = ymd(base);
      var md = function (day) { var y = addDays(m0, day - 1); return y > T ? null : y; };
      var x;
      if ((x = md(5))) mov(x, 'gasto', 0, null, 980 + rnd() * 420, 'Imprenta Ficticia · pedido tarjetas');
      if ((x = md(8))) mov(x, 'traspaso', 0, 4, 450 + rnd() * 250, 'Provisión IVA del mes');
      if ((x = md(10))) mov(x, 'amortizacion', 0, 2, 400, 'Amortización póliza');
      if ((x = md(12))) mov(x, 'ingreso', null, 0, 1400 + rnd() * 900, 'Abono remesa SEPA (demo)');
      if ((x = md(15))) mov(x, 'gasto', 0, null, 65 + rnd() * 30, 'Seguro furgoneta');
      if ((x = md(18))) mov(x, 'ingreso', null, 1, 600 + rnd() * 500, 'Liquidación TPV');
      if ((x = md(22))) mov(x, 'traspaso', 6, 0, 250 + rnd() * 300, 'Ingreso efectivo en banco');
      if ((x = md(25))) mov(x, 'gasto', 0, null, 210 + rnd() * 90, 'Cartonajes Demo · expositores');
      if ((x = md(27))) mov(x, 'ingreso', null, 0, 500 + rnd() * 700, 'Transferencias clientes');
      if (mth % 3 === 0 && (x = md(20))) mov(x, 'iva', 4, null, 1700 + rnd() * 700, 'Pago trimestral IVA (demo)');
      if (mth % 6 === 2 && (x = md(3))) mov(x, 'traspaso', 0, 5, 500, 'Al colchón');
    }
    // ---- Plan financiero: deudas, gastos fijos y ajustes ----
    [['Banco Demo', 'prestamo', 'autonomo', 8650, 312.40, 6.1, 6.6, 15000, 28],
     ['Banco Ejemplo', 'poliza', 'autonomo', 4250, 0, 5.2, 5.9, 15000, 10],
     ['Financiera Ficticia', 'leasing', 'mixto', 6120, 255, 4.9, 5.4, 14400, 24],
     ['Banco Demo', 'prestamo', 'personal', 3980, 186.75, 7.4, 8.1, 9000, 22]
    ].forEach(function (x, i) {
      var fin = new Date(T + 'T12:00:00'); fin.setMonth(fin.getMonth() + x[8]);
      db.debts.push({ id: uid(), user_id: U, creditor: x[0], debt_type: x[1], scope: x[2], current_balance: x[3], monthly_payment: x[4],
        tin: x[5], tae: x[6], original_amount: x[7], end_date: ymd(fin), notes: i === 1 ? 'Se renueva cada año (demo)' : null, sort_order: i + 1, created_at: now, updated_at: now });
    });
    [['Cuota de autónomos', 310, 'autonomo', 'Seguridad Social', null, true], ['Gestoría', 95, 'autonomo', 'Servicios', null, true],
     ['Seguro furgoneta', 68, 'autonomo', 'Vehículo', 'Anual prorrateado', true], ['Móvil e internet', 54, 'mixto', 'Suministros', null, true],
     ['Programas (Holded y otros)', 42, 'autonomo', 'Servicios', null, true], ['Trastero almacén', 120, 'autonomo', 'Local', null, true],
     ['Alquiler', 720, 'personal', 'Vivienda', null, true], ['Luz y agua', 96, 'personal', 'Suministros', null, true],
     ['Gimnasio', 39, 'personal', 'Ocio', 'En pausa (demo)', false]
    ].forEach(function (x, i) {
      db.fixed_expenses.push({ id: uid(), user_id: U, concept: x[0], monthly_amount: x[1], scope: x[2], category: x[3], detail: x[4],
        is_active: x[5], notes: null, sort_order: i + 1, created_at: now, updated_at: now });
    });
    db.editable_data.push({ id: uid(), user_id: U, item_key: 'plan', field_key: 'margin_mode', field_value: 'real', created_at: now, updated_at: now });
    db.editable_data.push({ id: uid(), user_id: U, item_key: 'plan', field_key: 'irpf_pct', field_value: '20', created_at: now, updated_at: now });

    // ---- Espacios: TOMÁS (dueño) y JP (colaborador) ----
    var J = o.jp.id;
    db.app_spaces.push({ owner_id: U, nombre: 'TOMÁS', orden: 1 }, { owner_id: J, nombre: 'JP', orden: 2 });
    db.app_members.push({ user_id: J, owner_id: U, role: 'depositos', activo: true }, { user_id: U, owner_id: J, role: 'completo', activo: true });
    // Quién hizo cada depósito: JP lleva uno de cada cinco de los últimos cuatro meses
    db.deposits.forEach(function (d) {
      var jp = d.deposit_number % 5 === 0 && diffDays(T, d.delivery_date) <= 120;
      d.created_by = jp ? J : U;
      d.recontado_por = d.status === 'abierto' ? null : (jp ? J : U);
      d.facturado_por = d.status === 'facturado' ? (jp ? J : U) : null;
    });
    var mesHoy = T.slice(0, 8) + '01', mAnt = new Date(mesHoy + 'T12:00:00'); mAnt.setMonth(mAnt.getMonth() - 1);
    db.colab_pagos.push({ owner_id: U, colab_id: J, mes: ymd(mAnt), pct: 30, irpf_pct: 20, updated_at: now });

    // Espacio de JP: el mismo catálogo sin costes, sus tiendas y unos pocos depósitos
    db.settings.push({ id: uid(), user_id: J, margin_brut_pct: 30, target_monthly_salary: 1500, working_days_month: 22,
      company_legal_name: 'JP Demo', company_cif: '00000099X', next_deposit_number: 1, created_at: now });
    var jpProds = db.products.filter(function (p) { return p.user_id === U; }).map(function (p) {
      var c = Object.assign({}, p, { id: uid(), user_id: J, current_cost: 0, reference_cost: 0 }); db.products.push(c); return c;
    });
    db.accounts.push({ id: uid(), user_id: J, label: 'Cuenta de JP', bank: 'Banco Demo', last4: '2468', account_type: 'Cuenta corriente', kind: 'operativa',
      balance: 1260.40, credit_limit: null, sort_order: 1, created_at: now, updated_at: now });
    var jpAcc = db.accounts[db.accounts.length - 1], jpN = 0;
    [['00000031K', 'Nuria Supuesta Vera', 'Papelería El Clip', 'Mutxamel', 'recargo_equivalencia', 'efectivo'],
     ['B00000032', 'Regalos Brisa S.L.', 'Regalos Brisa', 'El Campello', 'general', 'transferencia'],
     ['00000033E', 'Iván Figurado Pons', 'Estanco El Parque', 'Sant Joan', 'recargo_equivalencia', 'bizum']
    ].forEach(function (c, i) {
      var row = { id: uid(), user_id: J, nif: c[0], legal_name: c[1], commercial_name: c[2], email: 'tienda' + (i + 1) + '@ejemplo.test', phone: '600 000 00' + i,
        address: pick(STREETS) + ', ' + ri(1, 90), city: c[3], postal_code: '0355' + i, province: 'Alicante', country: 'ES', iban: null, iban_last4: null, bic: null,
        sepa_mandate_ref: null, sepa_mandate_date: null, sepa_seq_type: null, vat_regime: c[4], payment_method: c[5], internal_notes: null,
        is_client: true, is_supplier: false, is_active: true, requires_signature: false, created_at: addDays(T, -120) + 'T09:00:00.000Z', updated_at: now };
      db.clients.push(row);
      var fechas = [addDays(T, -96 + i * 3), addDays(T, -66 + i * 3), addDays(T, -36 + i * 3), addDays(T, -8 + i * 2)], prev = null;
      fechas.forEach(function (f, k) {
        var d = { id: uid(), user_id: J, client_id: row.id, location_id: null, delivery_date: f, recount_date: null, invoice_date: null, status: 'abierto',
          regime: null, client_has_re: null, payment_method: null, deposit_number: ++jpN, holded_invoice_id: null, holded_invoice_status: null, notes: null, client_note: null,
          created_by: J, recontado_por: null, facturado_por: null, created_at: f + 'T10:0' + k + ':00.000Z', updated_at: f + 'T10:0' + k + ':00.000Z' };
        db.deposits.push(d);
        [jpProds[0], jpProds[6], jpProds[8]].forEach(function (p, j) {
          db.deposit_lines.push({ id: uid(), user_id: J, deposit_id: d.id, product_id: p.id, product_code: p.code, product_name: p.name, qty_delivered: pick([20, 30, 40]),
            qty_remaining: null, unit_price: p.current_price, unit_cost: 0, vat_rate: p.vat_rate, sort_order: j + 1, created_at: d.created_at, updated_at: d.created_at });
        });
        if (prev) {
          prev.recount_date = f; prev.regime = 'A'; prev.payment_method = c[5]; prev.recontado_por = J; prev.updated_at = f + 'T11:00:00.000Z';
          db.deposit_lines.forEach(function (l) { if (l.deposit_id === prev.id) l.qty_remaining = Math.round(l.qty_delivered * (0.35 + rnd() * 0.4)); });
          if (diffDays(T, f) > 4) { prev.status = 'facturado'; prev.invoice_date = f; prev.facturado_por = J; prev.holded_invoice_id = 'demo-JP' + ('000' + prev.deposit_number).slice(-3); prev.holded_invoice_status = 'emitida'; }
          else prev.status = 'recontado';
          var t = depositTotals(db, prev), inm = c[5] !== 'transferencia';
          db.pending_collections.push({ id: uid(), user_id: J, deposit_id: prev.id, daily_record_id: null, invoice_date: f, expected_date: inm ? f : addDays(f, 30),
            amount: r2(t.total), regime: 'A', payment_method: c[5], client_name: row.commercial_name, status: inm || diffDays(T, f) > 40 ? 'cobrado' : 'pendiente', notes: null,
            collected_date: inm ? f : (diffDays(T, f) > 40 ? addDays(f, 20) : null), collected_account_id: inm || diffDays(T, f) > 40 ? jpAcc.id : null,
            collected_movement_id: null, remesa_exported_at: null, remesa_file_ref: null, created_at: f + 'T18:00:00.000Z' });
        }
        prev = d;
      });
    });
    db.settings.forEach(function (st) { if (st.user_id === J) st.next_deposit_number = jpN + 1; });
    // Historial de la tienda: visitas sin recuento y reposiciones (tarjetas añadidas sin recontar)
    db.deposit_events = [];
    var capT = function (x) { return x > T ? T : x; };
    var notas = ['Pide más infantiles para el escaparate.', 'Expositor movido junto a la caja: se ve mejor.', 'No quieren recontar hoy; vuelvo la semana que viene.',
      'Faltan sobres de recambio. Llevar en la próxima visita.', 'Navidad se está vendiendo bien, reponer antes del puente.'];
    db.deposits.filter(function (d) { return d.user_id === U; }).forEach(function (d, i) {
      var ls = db.deposit_lines.filter(function (l) { return l.deposit_id === d.id; });
      if (i % 2 === 0) db.deposit_events.push({ id: uid(), user_id: U, deposit_id: d.id, client_id: d.client_id, location_id: d.location_id || null, kind: 'visita',
        event_date: capT(addDays(d.delivery_date, 6)), note: notas[i % notas.length], lines: null, created_by: U, created_at: capT(addDays(d.delivery_date, 6)) + 'T11:00:00.000Z' });
      if (i % 3 === 1 && ls.length) db.deposit_events.push({ id: uid(), user_id: U, deposit_id: d.id, client_id: d.client_id, location_id: d.location_id || null, kind: 'reposicion',
        event_date: capT(addDays(d.delivery_date, 3)), note: 'Paquete por mensajería.', created_by: U, created_at: capT(addDays(d.delivery_date, 3)) + 'T10:00:00.000Z',
        lines: [{ product_id: ls[0].product_id, code: ls[0].product_code, name: ls[0].product_name, qty: 12, unit_price: num(ls[0].unit_price) }] });
    });
    return db;
  }

  // ---------- reglas por tabla (triggers / restricciones simuladas) ----------
  function unique(col, msgCode) {
    return function (row, db, tableName, selfId) {
      if (row[col] == null || row[col] === '') return null;
      var dup = (db[tableName] || []).some(function (r) { return r.id !== selfId && String(r[col]).trim().toLowerCase() === String(row[col]).trim().toLowerCase(); });
      return dup ? E('duplicate key value violates unique constraint "' + tableName + '_' + col + '_key"', '23505', 409) : null;
    };
  }
  var uNif = unique('nif'), uCode = unique('code'), uDep = unique('deposit_id');
  function locDup(row, db, selfId) {
    var dup = (db.client_locations || []).some(function (l) { return l.id !== selfId && l.client_id === row.client_id && String(l.name || '').trim().toLowerCase() === String(row.name || '').trim().toLowerCase(); });
    return dup ? E('duplicate key value violates unique constraint "client_locations_client_name_uidx"', '23505', 409) : null;
  }
  function rumAndLast4(db, r) {
    if (r.iban && !r.sepa_mandate_ref) { r.sepa_mandate_ref = 'MGL-DEMO-' + String(Date.now()).slice(-6); if (!r.sepa_mandate_date) r.sepa_mandate_date = today(); }
    if (r.iban) r.iban_last4 = String(r.iban).replace(/\s/g, '').slice(-4);
  }

  var tables = {
    clients: {
      defaults: function (r) { if (r.requires_signature == null) r.requires_signature = false; if (r.country == null) r.country = 'ES'; if (r.is_active == null) r.is_active = true; },
      beforeInsert: function (r, db) { return uNif(r, db, 'clients', null); },
      beforeUpdate: function (r, patch, db) { return 'nif' in patch ? uNif(Object.assign({}, r, patch), db, 'clients', r.id) : null; },
      afterWrite: rumAndLast4,
      afterDelete: function (db, r) { db.client_locations = (db.client_locations || []).filter(function (l) { return l.client_id !== r.id; }); }
    },
    products: {
      beforeInsert: function (r, db) { return uCode(r, db, 'products', null); },
      beforeUpdate: function (r, patch, db) { return 'code' in patch ? uCode(Object.assign({}, r, patch), db, 'products', r.id) : null; }
    },
    client_locations: {
      touch: true,
      defaults: function (r) { if (r.is_active == null) r.is_active = true; r.updated_at = r.created_at; },
      beforeInsert: function (r, db) { return String(r.name || '').trim() ? locDup(r, db, null) : E('El nombre de la tienda es obligatorio', '23514', 400); },
      beforeUpdate: function (r, patch, db) { return ('name' in patch) ? locDup(Object.assign({}, r, patch), db, r.id) : null; }
    },
    pending_collections: {
      beforeInsert: function (r, db) {
        if (!(num(r.amount) > 0)) return E('new row violates check constraint "pending_collections_amount_check"', '23514', 400);
        return uDep(r, db, 'pending_collections', null);
      }
    },
    deposits: {
      touch: true,
      // track_deposit_people(): quién crea, recuenta y factura lo pone el servidor
      defaults: function (r, db, ctx) {
        r.created_by = ctx.user.id;
        r.recontado_por = (r.status === 'recontado' || r.status === 'facturado') ? ctx.user.id : null;
        r.facturado_por = r.status === 'facturado' ? ctx.user.id : null;
      },
      patch: function (old, p, db, ctx) {
        delete p.created_by; delete p.recontado_por; delete p.facturado_por;
        if (p.status === 'recontado' && old.status === 'abierto') p.recontado_por = ctx.user.id;
        if (p.status === 'facturado' && old.status !== 'facturado') {
          p.facturado_por = ctx.user.id;
          if (old.status === 'abierto' && !old.recontado_por) p.recontado_por = ctx.user.id;
        }
        return p;
      },
      beforeDelete: function (r, db) {
        if ((db.deposit_signatures || []).some(function (s) { return s.deposit_id === r.id; }))
          return E('update or delete on table "deposits" violates foreign key constraint on table "deposit_signatures"', '23503', 409);
        return null;
      },
      afterDelete: function (db, r) { db.deposit_lines = (db.deposit_lines || []).filter(function (l) { return l.deposit_id !== r.id; }); }
    },
    deposit_lines: {
      touch: true,
      // set_line_cost(): el coste de la línea lo pone el servidor desde el producto
      defaults: function (r, db) { if (r.vat_rate == null) r.vat_rate = 21; var p = byId(db.products || [], r.product_id); r.unit_cost = p ? num(p.current_cost) : 0; },
      patch: function (old, p, db) {
        if ('product_id' in p && p.product_id !== old.product_id) { var pr = byId(db.products || [], p.product_id); p.unit_cost = pr ? num(pr.current_cost) : 0; }
        else delete p.unit_cost;
        return p;
      }
    },
    deposit_events: { defaults: function (r, db, ctx) { r.created_by = ctx.user.id; } },
    accounts: { touch: true },
    daily_records: { touch: true },
    expenses: { defaults: function (r) { if (!r.expense_date) r.expense_date = today(); } },
    settings: {},
    debts: { touch: true },
    fixed_expenses: { touch: true },
    editable_data: { touch: true }
  };

  // ---------- colaboradores (_colab_ventas del servidor) ----------
  function spaceName(full, id) { var s = (full.app_spaces || []).filter(function (x) { return x.owner_id === id; })[0]; return s ? s.nombre : ''; }
  function colabVentas(full, owner, colab, suEspacio) {
    return viewTotals(full).filter(function (v) {
      return (v.user_id === owner && [v.created_by, v.recontado_por, v.facturado_por].indexOf(colab) >= 0) || (suEspacio && v.user_id === colab);
    }).map(function (v) {
      var c = byId(full.clients || [], v.client_id) || {};
      var coste = (full.deposit_lines || []).filter(function (l) { return l.deposit_id === v.id; }).reduce(function (s, l) {
        var uc = num(l.unit_cost);
        if (!uc) { var p = (full.products || []).filter(function (x) { return x.user_id === owner && x.code === l.product_code; })[0]; uc = p ? num(p.current_cost) : 0; }
        return s + (num(l.qty_delivered) - num(l.qty_remaining)) * uc;
      }, 0);
      return { id: v.id, espacio: spaceName(full, v.user_id), deposit_number: v.deposit_number, cliente: c.commercial_name || c.legal_name || null, status: v.status,
        delivery_date: v.delivery_date, recount_date: v.recount_date, invoice_date: v.invoice_date, base: r2(v.base), total: r2(v.total), coste: r2(coste),
        payment_method: v.payment_method, collection_status: v.collection_status, en_holded: v.holded_invoice_id != null,
        creado: v.created_by === colab, recontado: v.recontado_por === colab, facturado: v.facturado_por === colab,
        cuenta: v.user_id === colab || v.recontado_por === colab || v.facturado_por === colab };
    });
  }
  function isColab(full, colab, owner) {
    return (full.app_members || []).some(function (m) { return m.user_id === colab && m.owner_id === owner && m.role === 'depositos'; });
  }

  // ---------- RPC simuladas ----------
  var rpc = {
    kpi_recaudacion: function (a, db) {
      var hoy = a.p_hoy || today(), mes0 = hoy.slice(0, 8) + '01';
      var rows = viewTotals(db).filter(function (r) { return (r.status === 'recontado' || r.status === 'facturado') && r.dia >= mes0; });
      return { hoy: r2(rows.filter(function (r) { return r.dia === hoy; }).reduce(function (s, r) { return s + r.total; }, 0)),
        mes: r2(rows.reduce(function (s, r) { return s + r.total; }, 0)), n: rows.length };
    },

    // Espacios a los que puede entrar quien llama (selector de space.js)
    mf_spaces: function (a, db, ctx) {
      var me = ctx.user.id, own = spaceName(db, me);
      var out = [{ id: me, nombre: own || String(ctx.user.email).split('@')[0], rol: 'propio', propio: true, orden: 0 }];
      (db.app_members || []).forEach(function (m) {
        if (m.user_id !== me || m.activo === false) return;
        var sp = (db.app_spaces || []).filter(function (x) { return x.owner_id === m.owner_id; })[0];
        out.push({ id: m.owner_id, nombre: sp ? sp.nombre : 'Espacio', rol: m.role, propio: false, orden: sp ? sp.orden : 99 });
      });
      var mine = (db.app_spaces || []).filter(function (x) { return x.owner_id === me; })[0];
      out[0].orden = mine ? mine.orden : 99;
      return out.sort(function (x, y) { return x.orden - y.orden || String(x.nombre).localeCompare(String(y.nombre)); })
        .map(function (x) { return { id: x.id, nombre: x.nombre, rol: x.rol, propio: x.propio }; });
    },

    dep_emisor_nif: function (a, db, ctx) {
      var st = (ctx.full.settings || []).filter(function (x) { return x.user_id === ctx.space; })[0];
      var nif = st && String(st.company_cif || '').trim();
      return nif || null;
    },

    // Cambiar la forma de pago: depósito + su cobro (Holded no se toca)
    deposit_set_payment: function (a, db) {
      var ok = ['efectivo', 'tarjeta', 'transferencia', 'bizum', 'pagare', 'remesa', 'otro'];
      if (ok.indexOf(a.p_method) < 0) throw E('Forma de pago no válida');
      var d = byId(db.deposits || [], a.p_deposit_id);
      if (!d) throw E('Depósito no encontrado');
      if (d.status !== 'recontado' && d.status !== 'facturado') throw E('La forma de pago se elige al liquidar el depósito');
      d.payment_method = a.p_method; d.updated_at = new Date().toISOString();
      var cobro = null;
      (db.pending_collections || []).forEach(function (p) { if (p.deposit_id === d.id) { p.payment_method = a.p_method; cobro = p.status; } });
      return { ok: true, payment_method: a.p_method, cobro_status: cobro, holded: d.holded_invoice_id ? 'manual' : 'sin_factura',
        holded_msg: d.holded_invoice_id ? 'Holded no deja modificar una factura ya emitida. Si quieres que la factura lo diga, cambia la forma de pago a mano en Holded.' : null };
    },

    // Cobrar varios pendientes de una vez (Tesorería)
    collect_pending: function (a, db, ctx) {
      var ids = a.p_ids || [];
      if (!a.p_date) throw E('Falta la fecha de cobro');
      if (!a.p_account_id) throw E('Falta la cuenta de destino');
      if (!ids.length) throw E('No hay cobros seleccionados');
      if (ids.length > 500) throw E('Demasiados cobros a la vez (máximo 500)');
      var uniq = ids.filter(function (x, i) { return ids.indexOf(x) === i; });
      var acc = byId(db.accounts || [], a.p_account_id);
      if (!acc) throw E('Cuenta de destino no encontrada');
      var total = 0, done = [], movs = db.movements || (db.movements = []);
      (db.pending_collections || []).filter(function (p) { return uniq.indexOf(p.id) >= 0 && p.status === 'pendiente'; })
        .sort(function (x, y) { return String(x.invoice_date) < String(y.invoice_date) ? -1 : String(x.invoice_date) > String(y.invoice_date) ? 1 : (x.id < y.id ? -1 : 1); })
        .forEach(function (p) {
          var mv = { id: ctx.uuid(), user_id: ctx.space, mov_date: a.p_date, mov_type: 'ingreso', origin_account_id: null, dest_account_id: acc.id, amount: num(p.amount),
            concept: 'Cobro ' + p.payment_method + (p.client_name ? ' · ' + p.client_name : '') + ' (fact ' + p.invoice_date + ')', created_at: new Date().toISOString() };
          movs.push(mv);
          p.status = 'cobrado'; p.collected_date = a.p_date; p.collected_account_id = acc.id; p.collected_movement_id = mv.id;
          total += num(p.amount);
          done.push({ id: p.id, deposit_id: p.deposit_id, amount: num(p.amount), client_name: p.client_name });
        });
      if (total > 0) acc.balance = r2(num(acc.balance) + total);
      return { n: done.length, total: r2(total), omitidos: uniq.length - done.length, cobrados: done };
    },

    // % que se paga al colaborador cada mes
    colab_guardar_pct: function (a, db, ctx) {
      var me = ctx.user.id;
      if (!isColab(ctx.full, a.p_colab, me)) throw E('No es colaborador tuyo', '42501');
      var mes = String(a.p_mes).slice(0, 8) + '01', pagos = db.colab_pagos || (db.colab_pagos = []);
      var ex = pagos.filter(function (p) { return p.owner_id === me && p.colab_id === a.p_colab && p.mes === mes; })[0];
      if (ex) { ex.pct = num(a.p_pct); ex.irpf_pct = num(a.p_irpf); ex.updated_at = new Date().toISOString(); }
      else pagos.push({ owner_id: me, colab_id: a.p_colab, mes: mes, pct: num(a.p_pct), irpf_pct: num(a.p_irpf), updated_at: new Date().toISOString() });
      return { ok: true };
    },

    // Panel del dueño: sus colaboradores, depósitos de uno de ellos, % guardados y su reserva IRPF del plan
    colab_panel: function (a, db, ctx) {
      var me = ctx.user.id, full = ctx.full, colab = a.p_colab || null;
      var mem = (full.app_members || []).filter(function (m) { return m.owner_id === me && m.role === 'depositos'; });
      var orden = function (id) { var s = (full.app_spaces || []).filter(function (x) { return x.owner_id === id; })[0]; return s ? s.orden : 99; };
      mem.sort(function (x, y) { return orden(x.user_id) - orden(y.user_id); });
      if (!colab && mem.length) colab = mem[0].user_id;
      if (colab && !isColab(full, colab, me)) throw E('No es colaborador tuyo', '42501');
      var su = (full.app_members || []).some(function (m) { return m.user_id === me && m.owner_id === colab && m.activo !== false && m.role === 'completo'; });
      var fecha = function (x) { return x.invoice_date || x.recount_date || x.delivery_date || ''; };
      var irpf = (full.editable_data || []).filter(function (e) { return e.user_id === me && e.item_key === 'plan' && e.field_key === 'irpf_pct'; })[0];
      return {
        colabs: mem.map(function (m) { return { id: m.user_id, nombre: spaceName(full, m.user_id) || 'Colaborador', activo: m.activo !== false }; }),
        colab: colab, su_espacio: su,
        ventas: colab ? colabVentas(full, me, colab, su).sort(function (x, y) { return fecha(x) < fecha(y) ? 1 : fecha(x) > fecha(y) ? -1 : y.deposit_number - x.deposit_number; }) : [],
        pagos: (full.colab_pagos || []).filter(function (p) { return p.owner_id === me && p.colab_id === colab; })
          .sort(function (x, y) { return x.mes < y.mes ? -1 : 1; }).map(function (p) { return { mes: p.mes, pct: p.pct, irpf_pct: p.irpf_pct }; }),
        irpf_plan: irpf && irpf.field_value !== '' ? irpf.field_value : null
      };
    },

    // Lo que ve el colaborador en su plan: base de sus ventas del mes y % fijado (o el último fijado)
    colab_mi_comision: function (a, db, ctx) {
      var me = ctx.user.id, full = ctx.full, mes = String(a.p_mes).slice(0, 8) + '01';
      var fin = new Date(mes + 'T12:00:00'); fin.setMonth(fin.getMonth() + 1); var hasta = ymd(fin);
      return (full.app_members || []).filter(function (m) { return m.user_id === me && m.activo !== false && m.role === 'depositos'; }).map(function (m) {
        var vs = colabVentas(full, m.owner_id, me, true).filter(function (x) { return x.cuenta && x.status === 'facturado' && x.invoice_date >= mes && x.invoice_date < hasta; });
        var base = r2(vs.reduce(function (s, x) { return s + x.base; }, 0));
        var pagos = (full.colab_pagos || []).filter(function (p) { return p.owner_id === m.owner_id && p.colab_id === me; }).sort(function (x, y) { return x.mes < y.mes ? -1 : 1; });
        var delMes = pagos.filter(function (p) { return p.mes === mes; })[0], ult = pagos.filter(function (p) { return p.mes <= mes; }).pop();
        var pct = delMes ? delMes.pct : (ult ? ult.pct : null);
        return { dueno: spaceName(full, m.owner_id) || 'Dueño', ventas: vs.length, base: base, pct: pct, pct_del_mes: !!delMes,
          pago: pct == null ? null : r2(base * pct / 100) };
      });
    },

    recalc_daily_record: function (a, db, ctx) { return recalcDaily(db, a.p_date, ctx.user); },

    dashboard_resumen: function (a, db) {
      var desde = (a.p_mes || today()).slice(0, 8) + '01';
      var dd = new Date(desde + 'T12:00:00'); dd.setMonth(dd.getMonth() + 1); dd.setDate(0);
      var hasta = ymd(dd), T = today();
      var V = viewTotals(db), lines = db.deposit_lines || [], prods = db.products || [], cli = db.clients || [], locs = db.client_locations || [];
      var liq = V.filter(function (r) { return (r.status === 'recontado' || r.status === 'facturado') && r.dia >= desde && r.dia <= hasta; });
      var liqIds = {}; liq.forEach(function (r) { liqIds[r.id] = 1; });
      var sum = function (arr, f) { return arr.reduce(function (s, x) { return s + f(x); }, 0); };
      var ventas = { liquidaciones: liq.length, neto: r2(sum(liq, function (r) { return r.base; })), bruto: r2(sum(liq, function (r) { return r.total; })),
        iva: r2(sum(liq, function (r) { return r.iva; })), re: r2(sum(liq, function (r) { return r.re; })),
        neto_a: r2(sum(liq, function (r) { return (r.regime || 'A') !== 'B' ? r.base : 0; })), neto_b: r2(sum(liq, function (r) { return (r.regime || 'A') === 'B' ? r.base : 0; })),
        bruto_a: r2(sum(liq, function (r) { return (r.regime || 'A') !== 'B' ? r.total : 0; })) };
      var vend = lines.filter(function (l) { return liqIds[l.deposit_id]; });
      var coste = r2(sum(vend, function (l) { return sold(l) * num(l.unit_cost); }));
      var agg = {};
      vend.forEach(function (l) {
        var k = l.product_code; agg[k] = agg[k] || { ref: k, nombre: (byId(prods, l.product_id) || {}).name || l.product_name, uds: 0, t: isTarjeta(k) };
        agg[k].uds += sold(l);
      });
      var refs = Object.keys(agg).map(function (k) { return agg[k]; }).filter(function (x) { return x.uds > 0; }).sort(function (x, y) { return y.uds - x.uds; });
      var gastosRows = (db.expenses || []).filter(function (e) { return e.expense_date >= desde && e.expense_date <= hasta; });
      var gc = {}; gastosRows.forEach(function (e) { var c = String(e.concept || '').trim().toLowerCase(); c = c.charAt(0).toUpperCase() + c.slice(1); gc[c] = (gc[c] || 0) + num(e.amount); });
      var gastos = r2(sum(gastosRows, function (e) { return num(e.amount); }));
      var tt = {};
      liq.forEach(function (r) {
        var c = byId(cli, r.client_id) || {}, l = r.location_id ? byId(locs, r.location_id) : null;
        var k = (c.commercial_name || c.legal_name || '—') + (l ? ' · ' + l.name : '');
        tt[k] = (tt[k] || 0) + r.total;
      });
      // En la calle (depósitos abiertos)
      var abiertos = (db.deposits || []).filter(function (d) { return d.status === 'abierto'; });
      var abIds = {}; abiertos.forEach(function (d) { abIds[d.id] = d; });
      var calleL = lines.filter(function (l) { return abIds[l.deposit_id]; });
      var pr = {};
      calleL.forEach(function (l) {
        var k = l.product_code; pr[k] = pr[k] || { ref: k, uds: 0, coste: 0, venta: 0 };
        pr[k].uds += num(l.qty_delivered); pr[k].coste += num(l.qty_delivered) * num(l.unit_cost); pr[k].venta += num(l.qty_delivered) * num(l.unit_price);
      });
      var tramos = [['0-30 días', 0, 30], ['31-60 días', 31, 60], ['61-90 días', 61, 90], ['Más de 90 días', 91, 1e9]].map(function (t) {
        var ds = abiertos.filter(function (d) { var age = diffDays(T, d.delivery_date); return age >= t[1] && age <= t[2]; });
        var ids = {}; ds.forEach(function (d) { ids[d.id] = 1; });
        return { tramo: t[0], depositos: ds.length, uds: sum(calleL.filter(function (l) { return ids[l.deposit_id]; }), function (l) { return num(l.qty_delivered); }) };
      });
      // Rotación 12 meses
      var d12 = new Date(hasta + 'T12:00:00'); d12.setFullYear(d12.getFullYear() - 1); var desde12 = ymd(d12);
      var liq12 = {}; V.forEach(function (r) { if ((r.status === 'recontado' || r.status === 'facturado') && r.dia > desde12 && r.dia <= hasta) liq12[r.id] = 1; });
      var rot = {};
      lines.forEach(function (l) {
        if (!liq12[l.deposit_id]) return;
        var k = l.product_code; rot[k] = rot[k] || { ref: k, entregadas: 0, vendidas: 0 };
        rot[k].entregadas += num(l.qty_delivered); rot[k].vendidas += sold(l);
      });
      var pcs = db.pending_collections || [];
      var est = {}; pcs.forEach(function (p) { est[p.status] = est[p.status] || { estado: p.status, n: 0, importe: 0 }; est[p.status].n++; est[p.status].importe += num(p.amount); });
      var met = {}; pcs.filter(function (p) { return p.status === 'pendiente'; }).forEach(function (p) { var m = p.payment_method || 'otro'; met[m] = met[m] || { metodo: m, n: 0, importe: 0 }; met[m].n++; met[m].importe += num(p.amount); });
      var anio = desde.slice(0, 4);
      var activos = cli.filter(function (c) { return c.is_client && c.is_active; });
      var visit = activos.filter(function (c) { return (db.deposits || []).some(function (d) { return d.client_id === c.id && ((d.delivery_date || '').slice(0, 4) === anio || (d.recount_date || '').slice(0, 4) === anio); }); });
      var vals = function (o) { return Object.keys(o).map(function (k) { return o[k]; }); };
      return {
        desde: desde, hasta: hasta, ventas: ventas, coste_vendido: coste,
        tarjetas_vendidas: sum(refs.filter(function (x) { return x.t; }), function (x) { return x.uds; }),
        tarjetas_por_ref: refs.filter(function (x) { return x.t; }).map(function (x) { return { ref: x.ref, uds: x.uds }; }),
        otros_vendidos: refs.filter(function (x) { return !x.t; }).map(function (x) { return { ref: x.ref, nombre: x.nombre, uds: x.uds }; }),
        gastos: gastos,
        gastos_por_concepto: Object.keys(gc).map(function (k) { return { concepto: k, importe: r2(gc[k]) }; }).sort(function (x, y) { return y.importe - x.importe; }),
        ganancia: r2(ventas.neto - coste - gastos),
        top_tiendas: Object.keys(tt).map(function (k) { return { cliente: k, bruto: r2(tt[k]) }; }).sort(function (x, y) { return y.bruto - x.bruto; }).slice(0, 10),
        calle: {
          depositos: abiertos.length, uds: sum(calleL, function (l) { return num(l.qty_delivered); }),
          tarjetas: sum(calleL.filter(function (l) { return isTarjeta(l.product_code); }), function (l) { return num(l.qty_delivered); }),
          coste: r2(sum(calleL, function (l) { return num(l.qty_delivered) * num(l.unit_cost); })),
          venta: r2(sum(calleL, function (l) { return num(l.qty_delivered) * num(l.unit_price); })),
          por_ref: vals(pr).map(function (x) { return { ref: x.ref, uds: x.uds, coste: r2(x.coste), venta: r2(x.venta) }; }).sort(function (x, y) { return y.uds - x.uds; }),
          antiguedad: tramos
        },
        rotacion: vals(rot).map(function (x) { return { ref: x.ref, entregadas: x.entregadas, vendidas: x.vendidas, pct: x.entregadas ? Math.round(x.vendidas * 1000 / x.entregadas) / 10 : 0 }; }),
        cobros_estado: vals(est).map(function (x) { return { estado: x.estado, n: x.n, importe: r2(x.importe) }; }),
        pendiente_por_metodo: vals(met).map(function (x) { return { metodo: x.metodo, n: x.n, importe: r2(x.importe) }; }),
        clientes: { anio: +anio, activos: activos.length, visitados: visit.length }
      };
    },

    sign_visit: function (a, db, ctx) {
      var items = a.p_items || [], name = String(a.p_signer_name || '').trim();
      if (!name) throw E('Falta el nombre de quien firma');
      if (!/^data:image\/png;base64,/.test(a.p_signature_png || '')) throw E('La firma no es válida');
      if (!items.length) throw E('No hay nada que firmar');
      var sigs = db.deposit_signatures || (db.deposit_signatures = []);
      var plan = items.map(function (it) {
        if (it.moment !== 'entrega' && it.moment !== 'recuento') throw E('Momento de firma no válido');
        var d = byId(db.deposits || [], it.deposit_id);
        if (!d) throw E('Depósito no encontrado');
        if (it.moment === 'recuento' && !d.recount_date) throw E('El depósito #' + d.deposit_number + ' aún no está recontado');
        if (sigs.some(function (s) { return s.deposit_id === d.id && s.moment === it.moment && !s.voided_at; }))
          throw E('El depósito #' + d.deposit_number + ' ya tiene firma de ' + it.moment);
        return { d: d, m: it.moment };
      });
      var at = new Date().toISOString();
      var firmas = plan.map(function (p) {
        var snap = snapshot(db, p.d, p.m), h = fakeHash(JSON.stringify(snap)), id = ctx.uuid();
        sigs.push({ id: id, user_id: ctx.user.id, deposit_id: p.d.id, moment: p.m, signer_name: name, signature_png: a.p_signature_png,
          content_snapshot: snap, content_hash: h, device_info: a.p_device_info || null, signed_at: at, voided_at: null, void_reason: null, created_at: at });
        return { signature_id: id, deposit_id: p.d.id, moment: p.m, hash: h };
      });
      return { ok: true, signed_at: at, firmas: firmas };
    },

    void_signature: function (a, db) {
      var reason = String(a.p_reason || '').trim();
      if (!reason) throw E('Indica el motivo de la anulación');
      var s = (db.deposit_signatures || []).filter(function (x) { return x.id === a.p_signature_id && !x.voided_at; })[0];
      if (!s) throw E('Firma no encontrada o ya anulada');
      s.voided_at = new Date().toISOString(); s.void_reason = reason;
      return null;
    },

    // Holded: lo único que NO funciona en la demo (no hay conexión ni simulación)
    holded_emit_invoice: function () { throw E('Holded no está disponible en el modo demo. Para simular la factura usa el régimen B y «Marcar facturado».'); },
    holded_send_invoice: function () { throw E('Holded no está disponible en el modo demo: no se envían facturas.'); },
    holded_pay_invoice: function () { throw E('Holded no está disponible en el modo demo'); }
  };

  window.MAGILU_DEMO_HOOKS = { version: 6, seed: seed, tables: tables, views: { v_deposit_totals: viewTotals }, rpc: rpc };
})();
