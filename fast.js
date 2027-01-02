// Magilu Finance · Arranque rápido
// ----------------------------------------------------------------------------
// Al abrir una pantalla se pinta al instante con lo último que se leyó del
// servidor (guardado en el iPhone) y, a la vez, se pide lo nuevo. Si lo nuevo
// es distinto, la pantalla se vuelve a pintar sola con esas respuestas (sin
// volver a pedirlas).
//  · Solo lecturas. En cuanto la pantalla escribe algo, se acaba el modo rápido
//    y todo va al servidor como siempre.
//  · Solo durante el arranque de la pantalla, y solo en las que lo activan con
//    mfFast.start(funciónQueRecarga).
//  · Una copia por usuario y por espacio: los datos nunca se mezclan.
// Se carga después de space.js y ANTES de offline.js.
// ----------------------------------------------------------------------------
(function () {
  'use strict';
  var noop = { start: function () {}, mode: function () { return 'off'; } };
  window.mfFast = noop;
  if (!window.supabase || typeof window.supabase.createClient !== 'function') return;
  if (!window.caches || !window.Response || !window.MF_SPACE || !MF_SPACE.uid) return;

  var STORE = 'mf-datos-v1';
  var MAX_AGE = 3 * 24 * 3600 * 1000;      // una copia de más de 3 días no se enseña
  var MAX_FAST_MS = 20000;                 // el modo rápido nunca dura más que esto
  // Funciones del servidor que solo leen (o que da igual pedir una vez, como hoy)
  var READ_RPC = { cobros_panel: 1, colab_mi_comision: 1, colab_panel: 1, dashboard_resumen: 1, ruta_panel: 1, rutas_fijas_panel: 1, dep_emisor_nif: 1, colab_liquidaciones_ver: 1, colab_cuenta: 1, copias_lista: 1, tareas_ver: 1, tareas_clave_estado: 1 };
  var SCOPE = 'https://datos.invalid/' + encodeURIComponent(MF_SPACE.uid) + '/' + encodeURIComponent(MF_SPACE.id || MF_SPACE.uid) + '/';

  var mode = 'idle';        // idle → fast → (wait → replay) → off
  var reloadFn = null, active = 0, changed = false, served = 0, mem = {}, endTimer = null, pill = null, pillTimer = null;
  var storeP = null;
  function store() { return storeP || (storeP = caches.open(STORE)); }

  function hash(s) {        // cyrb53
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0, ch; i < s.length; i++) { ch = s.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36);
  }
  function header(init, name) {
    var h = init && init.headers; if (!h) return '';
    if (typeof h.get === 'function') return h.get(name) || '';
    var low = name.toLowerCase();
    for (var k in h) if (k.toLowerCase() === low) return h[k] || '';
    return '';
  }
  // Clave de una lectura que se puede guardar, o null si no es una lectura
  function keyOf(url, method, init) {
    if (url.indexOf('/rest/v1/') < 0) return null;
    var rpc = /\/rest\/v1\/rpc\/([a-z0-9_]+)/i.exec(url);
    if (method === 'GET' && !rpc) { /* lectura de tabla o vista */ }
    else if (method === 'POST' && rpc && READ_RPC[rpc[1]]) { /* función que solo lee */ }
    else return null;
    var body = init && typeof init.body === 'string' ? init.body : '';
    return SCOPE + hash([method, url, body, header(init, 'Prefer'), header(init, 'Accept'), header(init, 'Range'), header(init, 'Accept-Profile')].join('\n'));
  }
  function isWrite(url, method) {
    return method !== 'GET' && method !== 'HEAD' && /\/(rest|functions|storage)\/v1\//.test(url);
  }
  function build(text, meta) {
    return new Response(meta.status === 204 ? null : text, { status: meta.status, statusText: meta.statusText || '', headers: meta.headers });
  }
  function metaOf(r) {
    var h = { 'x-mf-at': String(Date.now()) };
    ['content-type', 'content-range', 'content-profile', 'preference-applied'].forEach(function (n) { var v = r.headers.get(n); if (v) h[n] = v; });
    return { status: r.status, statusText: r.statusText, headers: h };
  }
  function save(key, text, meta) {
    return store().then(function (c) { return c.put(key, build(text, meta)); }).catch(function () {});
  }

  function showPill() {
    if (pill || !document.body) return;
    pill = document.createElement('div');
    pill.setAttribute('role', 'status');
    pill.textContent = 'Actualizando…';
    pill.style.cssText = 'position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 6px);transform:translateX(-50%);z-index:2147483000;' +
      'background:var(--card,#fff);color:var(--dim,#667);font:600 12px/1 var(--font,system-ui);padding:7px 12px;border-radius:99px;' +
      'box-shadow:0 4px 14px rgba(0,0,0,.14);pointer-events:none;';
    document.body.appendChild(pill);
  }
  function hidePill() { clearTimeout(pillTimer); if (pill) { pill.remove(); pill = null; } }

  function busy() {         // escribiendo en un campo: no se le repinta la pantalla debajo
    var a = document.activeElement, t = a && a.tagName;
    return t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT' || (a && a.isContentEditable);
  }
  function finish() {
    if (mode !== 'fast' || active > 0) return;
    hidePill();
    if (!changed || !reloadFn) { mode = 'off'; mem = {}; return; }
    var tries = 0;
    mode = 'wait';                                       // ya no se enseña nada guardado
    (function go() {
      if (mode !== 'wait') return;                       // entretanto se ha escrito algo: ya recargará la pantalla
      if (busy() && tries++ < 240) { setTimeout(go, 500); return; }
      mode = 'replay';
      var done = function () { mode = 'off'; mem = {}; };
      try { Promise.resolve(reloadFn()).then(done, done); } catch (e) { done(); }
      setTimeout(done, 15000);
    })();
  }
  function settle() {
    active--;
    if (active > 0) return;
    clearTimeout(endTimer);
    endTimer = setTimeout(finish, 80);                   // deja que arranque la siguiente tanda (páginas 2, 3…)
  }

  function wrap(real) {
    return function (input, init) {
      var plain = typeof input === 'string' || (window.URL && input instanceof URL);
      var url = plain ? String(input) : (input && input.url) || '';
      var method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      if (isWrite(url, method) && !keyOf(url, method, init)) {
        if (mode !== 'off') { mode = 'off'; mem = {}; hidePill(); }
        return real(input, init);
      }
      var key = (plain && !window.mfMirrorBusy) ? keyOf(url, method, init) : null;
      if (!key) return real(input, init);

      // Respuesta del servidor: se guarda siempre para la próxima vez que se abra la pantalla
      function network(compareWith) {
        var bg = init;
        if (compareWith != null && init && init.signal) { bg = Object.assign({}, init); delete bg.signal; }
        return real(input, bg).then(function (r) {
          if (r.status !== 200 && r.status !== 206) return r;
          var meta = metaOf(r);
          return r.text().then(function (text) {
            save(key, text, meta);
            if (compareWith != null) { mem[key] = { text: text, meta: meta }; if (text !== compareWith) changed = true; }
            return build(text, meta);
          });
        });
      }

      if (mode === 'replay' && mem[key]) return Promise.resolve(build(mem[key].text, mem[key].meta));
      if (mode !== 'fast') return network(null);

      active++;
      return store().then(function (c) { return c.match(key); }).catch(function () { return null; }).then(function (hit) {
        var at = hit ? Number(hit.headers.get('x-mf-at')) || 0 : 0;
        if (!hit || Date.now() - at > MAX_AGE || mode !== 'fast') {
          return network(null).then(function (r) { settle(); return r; }, function (e) { settle(); throw e; });
        }
        return hit.clone().text().then(function (old) {
          served++;
          if (!pillTimer && !pill) pillTimer = setTimeout(function () { if (mode === 'fast' && active > 0) showPill(); }, 450);
          network(old).then(settle, settle);
          return hit;
        });
      });
    };
  }

  var orig = window.supabase.createClient;
  window.supabase.createClient = function (url, key, opts) {
    opts = Object.assign({}, opts || {});
    opts.global = Object.assign({}, opts.global || {});
    var base = opts.global.fetch || function (i, n) { return fetch(i, n); };
    opts.global.fetch = wrap(base);
    var c = orig.call(this, url, key, opts);
    try { c.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT') caches.delete(STORE); }); } catch (e) {}
    return c;
  };

  window.mfFast = {
    // La pantalla lo llama justo antes de su primera carga, con la función que la vuelve a cargar
    start: function (fn) {
      if (mode !== 'idle') return;
      if (navigator.onLine === false) { mode = 'off'; return; }   // sin conexión manda offline.js
      reloadFn = fn; mode = 'fast';
      setTimeout(function () { if (mode === 'fast') { active = 0; finish(); } }, MAX_FAST_MS);   // algo no contesta: se sigue con lo que haya llegado
    },
    mode: function () { return mode; },
    stats: function () { return { mode: mode, served: served, active: active, changed: changed }; }
  };
})();
