// Magilu Finance · interfaz compartida (Liquid Glass)
// ----------------------------------------------------------------------------
// Solo interfaz: tema claro/oscuro, barra superior, barra inferior y hojas.
// No toca datos ni cálculos. Se carga como primer elemento de <body> en todas
// las páginas (la barra superior tiene que existir antes de que privacy.js y
// space.js busquen dónde poner sus controles).
// El tema se guarda por dispositivo en localStorage (clave mf_theme):
//   'auto' (por defecto, sigue al móvil) · 'light' · 'dark'
// ----------------------------------------------------------------------------
(function () {
  'use strict';
  var html = document.documentElement;
  var KEY = 'mf_theme';
  var COLORS = { light: '#eef3fb', dark: '#060f1c' };

  // ------------------------------------------------------------------ tema
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function getPref() {
    var v = null;
    try { v = localStorage.getItem(KEY); } catch (e) { /* sin almacenamiento: automático */ }
    return v === 'light' || v === 'dark' ? v : 'auto';
  }
  function resolved(pref) { return pref === 'auto' ? (mq && mq.matches ? 'dark' : 'light') : pref; }
  var themeListeners = [];
  function applyTheme() {
    var pref = getPref(), t = resolved(pref);
    html.setAttribute('data-theme', t);
    html.setAttribute('data-theme-pref', pref);
    html.style.colorScheme = t;
    var m = document.querySelector('meta[name="theme-color"]');
    if (!m) { m = document.createElement('meta'); m.name = 'theme-color'; document.head.appendChild(m); }
    m.content = document.body && document.body.classList.contains('ui-has-hero') && !scrolledPast ? '#0a2354' : COLORS[t];
    themeListeners.forEach(function (f) { try { f(t, pref); } catch (e) { /* noop */ } });
  }
  function setPref(pref) {
    try { if (pref === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, pref); } catch (e) { /* solo esta página */ }
    if (pref !== getPref()) {   // sin almacenamiento: al menos en esta página
      html.setAttribute('data-theme', resolved(pref)); html.style.colorScheme = resolved(pref);
    }
    applyTheme();
  }
  var scrolledPast = false;
  if (mq) {
    var onMq = function () { applyTheme(); };
    if (mq.addEventListener) mq.addEventListener('change', onMq); else if (mq.addListener) mq.addListener(onMq);
  }
  // Otra pestaña ha cambiado el tema
  window.addEventListener('storage', function (e) { if (e.key === KEY || e.key === null) applyTheme(); });

  // ------------------------------------------------------------------ iconos (trazo)
  var I = {
    casa: 'M4 11l8-7 8 7v8.5a.5.5 0 0 1-.5.5H14.5v-6h-5v6H4.5a.5.5 0 0 1-.5-.5z',
    caja: 'M4 8l8-4 8 4v8.5l-8 4-8-4zM4 8l8 4 8-4M12 12v8.5',
    barras: 'M5 20v-7M12 20V4M19 20v-11',
    carta: 'M5 6.5l9-2.5v16l-9-2.5zM14 6h4.5a.5.5 0 0 1 .5.5v11a.5.5 0 0 1-.5.5H14',
    check: 'M5 5h14v15H5zM9 3.5h6v3H9zM8.5 13l2.5 2.5 4.5-5',
    fact: 'M6 3.5h12v17l-3-2-3 2-3-2-3 2zM9 8.5h6M9 12.5h6',
    euro: 'M17 6.5A7 7 0 1 0 17 17.5M4 10.5h9M4 13.5h8',
    persona: 'M12 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c.5-4 3.5-6 7.5-6s7 2 7.5 6',
    personas: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.4-3.6 3-5.5 6.5-5.5s6.1 1.9 6.5 5.5M16 4.2a3.5 3.5 0 0 1 0 6.6M18 14.8c2 .7 3.2 2.4 3.5 5.2',
    gasto: 'M12 4v13M6 11.5l6 6 6-6M5 21h14',
    camara: 'M4 8.5h3.2L9 6h6l1.8 2.5H20a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9.5a1 1 0 0 1 1-1zM12 16.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z',
    tag: 'M4 4h8l8.5 8.5-8 8L4 12zM8.2 8.2h.01',
    firma: 'M4 18c3-9 6-13 8-12s-4 10-1 10 4-5 6-5-1 5 3 5',
    mas: 'M12 5v14M5 12h14',
    cerrar: 'M6 6l12 12M18 6L6 18',
    atras: 'M15 5l-7 7 7 7',
    chev: 'M9 5l7 7-7 7',
    abajo: 'M5 9l7 7 7-7',
    buscar: 'M11 17.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM16 16l4.5 4.5',
    ojo: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 14.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6z',
    ojoNo: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 14.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6zM4 4l16 16',
    luna: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z',
    sol: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
    pdf: 'M7 3.5h7l4 4v13H7zM14 3.5v4h4M9.5 13h5M9.5 16.5h5',
    copiar: 'M11.5 9h6a2.5 2.5 0 0 1 2.500 2.500v6a2.500 2.500 0 0 1-2.500 2.500h-6A2.500 2.500 0 0 1 9 17.500v-6A2.500 2.500 0 0 1 11.500 9zM5 15V6.500A2.500 2.500 0 0 1 7.500 4H15',
    compartir: 'M12 15V4M8 7.5l4-4 4 4M6 12v7.500h12V12',
    correo: 'M4 6h16v12H4zM4 7l8 6 8-6',
    papelera: 'M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13M10 11v5.500M14 11v5.500',
    editar: 'M4 20l1-4L16.5 4.500l3 3L8 19zM14.500 6.500l3 3',
    calendario: 'M5 6h14v14H5zM5 10h14M9 3.500v4M15 3.500v4',
    reloj: 'M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17zM12 7.500V12l3 2',
    banco: 'M4 9.500l8-5 8 5zM6 10v7M10 10v7M14 10v7M18 10v7M4 19.500h16',
    descargar: 'M12 4v11M8 11.500l4 4 4-4M5 20h14',
    subir: 'M12 16V5M8 8.500l4-4 4 4M5 20h14',
    sync: 'M4.500 12a7.500 7.500 0 0 1 13-5l1.500 1.500M19.500 12a7.500 7.500 0 0 1-13 5L5 15.500M19 4.500v4h-4M5 19.500v-4h4',
    aviso: 'M12 4l9 15.500H3zM12 10v4.500M12 17.200h.01',
    ok: 'M5 12.500l4.500 4.500L19 7.500',
    tienda: 'M4 10l1.500-5.500h13L20 10M5 10v9.500h14V10M4 10h16M10 19.500v-5h4v5',
    ajustes: 'M5 7h9M18 7h1M5 12h1M10 12h9M5 17h7M16 17h3M16 5v4M8 10v4M14 15v4',
    grafico: 'M4 19.500h16M6.500 16v-5M11 16V6M15.500 16v-7M20 16v-3',
    plan: 'M4 18l5-6 4 3 7-9M15 6h5v5',
    mapa: 'M9 4.500l-5 2v13l5-2 6 2 5-2v-13l-5 2zM9 4.500v13M15 6.500v13',
    salir: 'M10 4.500H5v15h5M14 8l4 4-4 4M18 12H9',
    lista: 'M8 6.500h12M8 12h12M8 17.500h12M4 6.500h.01M4 12h.01M4 17.500h.01',
    copia: 'M12 3.500v9M8.500 9l3.500 3.500L15.500 9M5 14v5.500h14V14',
    mov: 'M4 8h13M14 5l3 3-3 3M20 16H7M10 13l-3 3 3 3',
    dinero: 'M3.500 7h17v10h-17zM12 14.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM6.500 10v4M17.500 10v4',
    info: 'M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17zM12 11v5.500M12 7.800h.01',
    candado: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
    deshacer: 'M8 5L4 9l4 4M4 9h10a5.500 5.500 0 0 1 0 11H9'
  };
  // Los trazos de la referencia usan decimales con ceros de relleno (8.500): se normalizan
  Object.keys(I).forEach(function (k) { I[k] = I[k].replace(/(\.\d*?[1-9])0+(?=\D|$)/g, '$1'); });
  function icon(name, cls) {
    return '<svg class="ui-i' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true"><path d="' + (I[name] || name) + '"></path></svg>';
  }
  function el(tag, attrs, inner) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { if (attrs[k] != null) e.setAttribute(k, attrs[k]); });
    if (inner != null) e.innerHTML = inner;
    return e;
  }
  // ------------------------------------------------------------------ diálogos
  // Preguntas y avisos de la app (sustituyen a los confirm()/prompt() del sistema). Tarjeta de vidrio centrada.
  // ask({ title, body, html, input, ok, cancel, danger, tone }) → Promise<{ ok, value }>
  //   input: { type, placeholder, value, multiline, required, requiredMsg }   tone: 'warn' | 'danger' | 'info'
  var dlgN = 0;
  function ask(o) {
    o = o || {};
    return new Promise(function (resolve) {
      var tone = o.tone || (o.danger ? 'danger' : 'info'), id = 'uiDlg' + (++dlgN), prev = document.activeElement, inp = o.input;
      var scrim = el('div', { 'class': 'ui-dlg-scrim' });
      var box = el('div', { 'class': 'ui-dlg ui-glass', tabindex: '-1', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': id },
        '<div class="ui-dlg-ic ' + tone + '" aria-hidden="true">' + icon(tone === 'danger' ? (/eliminar|borrar/i.test(o.title || '') ? 'papelera' : 'aviso') : tone === 'warn' ? 'aviso' : inp ? 'editar' : 'info') + '</div>'
        + '<h2 id="' + id + '">' + esc(o.title || '¿Seguro?') + '</h2>'
        + (o.html ? '<div class="ui-dlg-body">' + o.html + '</div>' : o.body ? '<div class="ui-dlg-body">' + esc(o.body).replace(/\n/g, '<br>') + '</div>' : '')
        + (inp ? (inp.multiline ? '<textarea class="ui-dlg-in" rows="3"></textarea>' : '<input class="ui-dlg-in" type="' + esc(inp.type || 'text') + '"' + (inp.type === 'email' ? ' autocapitalize="off" autocorrect="off" inputmode="email"' : '') + '>') : '')
        + '<div class="ui-dlg-btns' + (o.cancel === false ? ' one' : '') + '">' + (o.cancel === false ? '' : '<button type="button" class="ui-btn2" data-no>' + esc(o.cancel || 'Cancelar') + '</button>')
        + '<button type="button" class="ui-cta' + (o.danger ? ' danger' : '') + '" data-ok>' + esc(o.ok || 'Aceptar') + '</button></div>');
      scrim.appendChild(box); document.body.appendChild(scrim);
      var field = box.querySelector('.ui-dlg-in'), okB = box.querySelector('[data-ok]');
      if (field) { field.value = inp.value || ''; field.placeholder = inp.placeholder || ''; field.setAttribute('aria-label', inp.placeholder || o.title || ''); }
      function done(ok) {
        if (ok && field && inp.required && !field.value.trim()) { toast(inp.requiredMsg || 'Este campo es obligatorio', true); field.focus(); return; }
        document.removeEventListener('keydown', key, true); scrim.remove();
        if (prev && prev.focus) { try { prev.focus({ preventScroll: true }); } catch (e) { /* noop */ } }
        resolve({ ok: ok, value: ok && field ? field.value.trim() : null });
      }
      function key(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); }
        else if (e.key === 'Enter' && field && !inp.multiline && document.activeElement === field) { e.preventDefault(); done(true); }
      }
      document.addEventListener('keydown', key, true);
      okB.addEventListener('click', function () { done(true); });
      var noB = box.querySelector('[data-no]'); if (noB) noB.addEventListener('click', function () { done(false); });
      scrim.addEventListener('click', function (e) { if (e.target === scrim) done(false); });
      setTimeout(function () { try { (field || box).focus({ preventScroll: true }); if (field && field.select && inp.value) field.select(); } catch (e) { /* noop */ } }, 60);
    });
  }
  // Un mensaje de los de antes («¿Eliminar X?\n\nNo se puede deshacer.») repartido en título y texto
  function parts(msg) {
    var m = String(msg == null ? '' : msg).replace(/^\s*(ATENCIÓN|Atención)[:\s]*/, '').trim(), t, b = '', i = m.indexOf('\n\n'), q;
    if (i > 0) { t = m.slice(0, i); b = m.slice(i + 2).replace(/^\s*(ATENCIÓN|Atención):\s*/, ''); }
    else if (m.charAt(0) === '¿' && (q = m.indexOf('?')) > 0 && q < m.length - 1) { t = m.slice(0, q + 1); b = m.slice(q + 1).trim().replace(/^\((.*)\)$/, '$1'); if (b) b = b.charAt(0).toUpperCase() + b.slice(1); }
    else if (m.length <= 70) t = m;
    else { t = 'Confirma'; b = m; }
    var v = (/^¿\s*(dar de baja|cerrar sesión|[a-záéíóúñ]+(?:ar|er|ir))\b/i.exec(t) || [])[1] || '';
    var danger = /^(eliminar|borrar|quitar|descartar|dar de baja)$/i.test(v);
    var ok = !v || /^(volver|querer|poder|seguir)$/i.test(v) ? (/^seguir$/i.test(v) ? 'Seguir' : 'Aceptar') : v.charAt(0).toUpperCase() + v.slice(1).toLowerCase();
    return { title: t, body: b, ok: ok, danger: danger };
  }
  function norm(o) {
    if (o && typeof o === 'object') return o;
    return parts(o);
  }
  // confirm('texto') o confirm({ title, body, ok, cancel, danger, tone }) → Promise<boolean>
  function confirmDlg(o) { return ask(norm(o)).then(function (r) { return r.ok; }); }
  // prompt('texto', valor) o prompt({ title, body, input, ok }) → Promise<string | null>
  function promptDlg(o, def) {
    if (!o || typeof o !== 'object') { var p = parts(o); o = { title: p.title.replace(/:\s*$/, ''), body: p.body, ok: 'Aceptar', input: { value: def || '' } }; }
    if (!o.input) o.input = { value: def || '' };
    return ask(o).then(function (r) { return r.ok ? r.value : null; });
  }

  // Deslizar una fila hacia la izquierda para borrarla. Pasado el umbral se borra al soltar; si no, vuelve a su sitio.
  // La fila debe estar ya en la página. onDelete se llama cuando la fila ha salido.
  function swipe(row, onDelete, label) {
    var wrap = el('div', { 'class': 'ui-swipe' }), bg = el('div', { 'class': 'ui-swipe-bg', 'aria-hidden': 'true' }, '<span>' + esc(label || 'Borrar') + '</span>' + icon('papelera'));
    row.parentNode.insertBefore(wrap, row); wrap.appendChild(bg); wrap.appendChild(row); row.classList.add('ui-swipe-row');
    var x0 = 0, y0 = 0, dx = 0, mode = null, moved = false, gone = false;
    function thr() { return Math.min(150, wrap.offsetWidth * 0.38); }
    row.addEventListener('touchstart', function (e) {
      if (gone || e.touches.length !== 1) { mode = 'v'; return; }
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; mode = null; moved = false; row.style.transition = 'none';
    }, { passive: true });
    row.addEventListener('touchmove', function (e) {
      if (mode === 'v' || gone) return;
      var ax = e.touches[0].clientX - x0, ay = e.touches[0].clientY - y0;
      if (!mode) { if (Math.abs(ax) < 8 && Math.abs(ay) < 8) return; mode = (ax < 0 && Math.abs(ax) > Math.abs(ay) * 1.3) ? 'h' : 'v'; if (mode === 'v') return; }
      e.preventDefault(); moved = true; dx = Math.min(0, ax);
      row.style.transform = 'translateX(' + dx + 'px)'; wrap.classList.toggle('go', -dx > thr());
    }, { passive: false });
    function end() {
      if (mode !== 'h' || gone) return;
      mode = null; row.style.transition = 'transform .22s cubic-bezier(.2, .9, .3, 1)';
      if (-dx > thr()) {
        gone = true; row.style.transform = 'translateX(-105%)';
        wrap.style.height = wrap.offsetHeight + 'px'; wrap.offsetHeight; wrap.style.transition = 'height .22s ease .12s, opacity .22s ease .12s'; wrap.style.height = '0'; wrap.style.opacity = '0';
        setTimeout(function () { wrap.remove(); try { onDelete(); } catch (err) { console.error(err); } }, 360);
      } else { row.style.transform = ''; wrap.classList.remove('go'); }
    }
    row.addEventListener('touchend', end); row.addEventListener('touchcancel', function () { dx = 0; end(); });
    // Tras deslizar, el toque no cuenta como pulsación (no abre el enlace ni marca la tarea)
    row.addEventListener('click', function (e) { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);
    return wrap;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // ------------------------------------------------------------------ páginas y pestañas
  var page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  if (!/\.html$/.test(page)) page = 'index.html';
  // Tesorería sirve dos pantallas: la del dinero y, con #cobros o #formas, lo pendiente de cobro (pestaña Cobros)
  var hash0 = (location.hash || '').replace(/^#/, '');
  var view = page === 'tesoreria.html' && (hash0 === 'cobros' || hash0 === 'formas') ? page + '#' + hash0 : page;
  var TABS = [
    { id: 'inicio', name: 'Inicio', icon: 'casa', href: './index.html', pages: ['index.html'] },
    { id: 'operativa', name: 'Tiendas', icon: 'tienda', href: './depositos.html', pages: ['depositos.html', 'contactos.html', 'ruta.html', 'rutas.html', 'facturas.html'] },
    { id: 'finanzas', name: 'Dinero', icon: 'barras', href: './tesoreria.html', pages: ['tesoreria.html', 'pagos.html', 'recaudacion.html', 'dashboard.html', 'plan_financiero_magilu.html'] },
    { id: 'cobros', name: 'Cobros', icon: 'correo', href: './cobros.html', pages: ['cobros.html', 'tesoreria.html#cobros', 'tesoreria.html#formas'] }
  ];
  // Ajustes no está en la barra: se abre al tocar tu nombre. Colaboradores y Catálogo cuelgan de ahí.
  var AJUSTES = { id: 'ajustes', name: 'Ajustes', icon: 'ajustes', href: './ajustes.html', pages: ['ajustes.html', 'colaboradores.html', 'liquidaciones.html', 'productos.html'] };
  // Secciones de cada pestaña: una fila bajo la barra superior, igual en todas sus pantallas
  var SUBS = {
    operativa: [['Depósitos', './depositos.html', 'depositos.html'], ['Contactos', './contactos.html', 'contactos.html'], ['Ruta', './ruta.html', 'ruta.html'], ['Facturas', './facturas.html', 'facturas.html']],
    finanzas: [['Tesorería', './tesoreria.html', 'tesoreria.html'], ['Pagos', './pagos.html', 'pagos.html'], ['Recaudación', './recaudacion.html', 'recaudacion.html'], ['Análisis', './dashboard.html', 'dashboard.html'], ['Plan', './plan_financiero_magilu.html', 'plan_financiero_magilu.html']],
    cobros: [['Reclamar', './cobros.html', 'cobros.html'], ['Pendientes', './tesoreria.html#cobros', 'tesoreria.html#cobros'], ['Por forma de pago', './tesoreria.html#formas', 'tesoreria.html#formas']]
  };
  var TITLES = { 'index.html': 'Inicio', 'depositos.html': 'Depósitos', 'contactos.html': 'Contactos', 'colaboradores.html': 'Colaboradores', 'liquidaciones.html': 'Liquidaciones', 'ruta.html': 'Ruta', 'rutas.html': 'Rutas fijas',
    'tesoreria.html': 'Tesorería', 'cobros.html': 'Cobros', 'pagos.html': 'Pagos', 'recaudacion.html': 'Recaudación', 'dashboard.html': 'Análisis', 'plan_financiero_magilu.html': 'Plan', 'productos.html': 'Catálogo', 'facturas.html': 'Facturas', 'ajustes.html': 'Ajustes' };
  // Colaborador de depósitos: solo lo que necesita para visitar tiendas (la Ruta se abre desde Inicio, Depósitos y «+»)
  var DEP_TABS = [
    { id: 'inicio', name: 'Inicio', icon: 'casa', href: './index.html', pages: ['index.html'] },
    { id: 'operativa', name: 'Depósitos', icon: 'caja', href: './depositos.html', pages: ['depositos.html', 'ruta.html', 'facturas.html'] },
    { id: 'contactos', name: 'Contactos', icon: 'persona', href: './contactos.html', pages: ['contactos.html'] },
    { id: 'finanzas', name: 'Finanzas', icon: 'barras', href: './tesoreria.html', pages: ['tesoreria.html', 'pagos.html', 'recaudacion.html', 'dashboard.html', 'plan_financiero_magilu.html', 'cobros.html'] }
  ];
  var tab = TABS.concat([AJUSTES]).filter(function (t) { return t.pages.indexOf(view) >= 0; })[0] || TABS[0];
  var isRoot = tab.pages[0] === page || view !== page;
  if (view !== page) html.classList.add('ui-view-cobros');
  html.classList.add('ui-split');   // Tesorería sin sus pestañas de cobros (se quita para el colaborador, que no tiene pestaña Cobros)
  // ¿Solo Depósitos en este espacio? (space.js; se sabe al terminar de cargar la página)
  // Colaborador: trabaja en el espacio del dueño y lleva sus finanzas en el suyo, sin cambiar de espacio a mano
  function colab() { return !!(window.MF_SPACE && window.MF_SPACE.colab); }
  function depOnly() { return !!(window.MF_SPACE && !window.MF_SPACE.propio && window.MF_SPACE.rol === 'depositos'); }
  function foreign() { return !!(window.MF_SPACE && !window.MF_SPACE.propio); }

  // ------------------------------------------------------------------ barra superior
  var top = el('header', { 'class': 'ui-top', id: 'uiTop' });
  var left;
  if (isRoot) {
    left = el('button', { type: 'button', 'class': 'ui-top-btn ui-acct', id: 'uiAcct', 'aria-label': 'Cuenta y apariencia' }, '<span class="ui-av" id="uiAv">·</span><span id="uiName">Cuenta</span>');
    left.addEventListener('click', openAccount);
  } else {
    left = el('a', { 'class': 'ui-top-btn', href: tab.href, 'aria-label': 'Volver a ' + tab.name }, icon('atras'));
  }
  var title = el('span', { 'class': 'ui-top-title', id: 'uiTitle' });
  title.textContent = TITLES[page] || '';
  var tools = el('span', { 'class': 'ui-top-tools' }, '<span data-privacy-slot></span>');
  var flip = el('button', { type: 'button', 'class': 'ui-top-btn', id: 'uiFlip' });
  flip.addEventListener('click', function () { setPref(html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'); });
  tools.appendChild(flip);
  top.appendChild(left); top.appendChild(title); top.appendChild(tools);
  themeListeners.push(function (t) {
    flip.innerHTML = icon(t === 'dark' ? 'sol' : 'luna');
    flip.setAttribute('aria-label', t === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro');
  });

  // ------------------------------------------------------------------ barra inferior
  var nav = el('nav', { 'class': 'ui-nav', id: 'uiNav', 'aria-label': 'Principal', style: 'visibility:hidden' });
  var tabsBox = el('div', { 'class': 'ui-tabs ui-glass' });
  var fab = el('button', { type: 'button', 'class': 'ui-fab', id: 'uiFab', 'aria-label': 'Crear nuevo' }, icon('mas'));
  fab.addEventListener('click', openNew);
  nav.appendChild(tabsBox); nav.appendChild(fab);
  function renderTabs() {
    var dep = depOnly() || colab(), list = dep ? DEP_TABS : TABS;
    if (dep) { tab = DEP_TABS.filter(function (t) { return t.pages.indexOf(page) >= 0; })[0] || (page === 'ajustes.html' ? AJUSTES : DEP_TABS[1]); html.classList.remove('ui-split', 'ui-view-cobros'); }
    var at = list.indexOf(tab);
    tabsBox.innerHTML = '<span class="ui-tab-pill" style="width:calc((100% - 10px) / ' + list.length + ');transform:translateX(' + (Math.max(at, 0) * 100) + '%);' + (at < 0 ? 'opacity:0' : '') + '"></span>'
      + list.map(function (t) {
        var name = t.name;
        return '<a class="ui-tab" href="' + t.href + '"' + (t === tab ? ' aria-current="page"' : '') + '>' + icon(t.icon) + esc(name) + '</a>';
      }).join('');
    nav.style.visibility = '';
    renderSub(dep);
  }
  var sub = el('nav', { 'class': 'ui-sub', id: 'uiSub', 'aria-label': 'Secciones', hidden: '' });
  function renderSub(dep) {
    var items = SUBS[tab.id] || [], key = dep ? page : view;
    if (dep) items = tab.id === 'cobros' ? [] : items.filter(function (x) { return tab.pages.indexOf(x[2]) >= 0; });
    if (items.length < 2 || !items.some(function (x) { return x[2] === key; })) { sub.hidden = true; return; }
    sub.innerHTML = items.map(function (x) { return '<a href="' + x[1] + '"' + (x[2] === key ? ' aria-current="page"' : '') + '>' + esc(x[0]) + '</a>'; }).join('');
    sub.hidden = false;
    document.body.classList.add('ui-has-sub');
    var on = sub.querySelector('[aria-current]');
    if (on) sub.scrollLeft = Math.max(0, on.offsetLeft - (sub.clientWidth - on.offsetWidth) / 2);
  }

  // ------------------------------------------------------------------ hojas
  var sheetEl = null, scrimEl = null, lastFocus = null;
  function closeSheet() {
    if (sheetEl) sheetEl.remove();
    if (scrimEl) scrimEl.remove();
    sheetEl = scrimEl = null;
    document.body.classList.remove('ui-sheet-open');
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) { /* noop */ } }
  }
  function openSheet(label, inner, cls) {
    closeSheet();
    lastFocus = document.activeElement;
    scrimEl = el('button', { type: 'button', 'class': 'ui-scrim', 'aria-label': 'Cerrar' });
    scrimEl.addEventListener('click', closeSheet);
    sheetEl = el('div', { 'class': 'ui-sheet ui-glass' + (cls ? ' ' + cls : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': label }, inner);
    document.body.appendChild(scrimEl); document.body.appendChild(sheetEl);
    document.body.classList.add('ui-sheet-open');
    var f = sheetEl.querySelector('[data-autofocus]') || sheetEl.querySelector('button, a');
    if (f) { try { f.focus({ preventScroll: true }); } catch (e) { /* noop */ } }
    return sheetEl;
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheetEl) closeSheet(); });

  function themeThumb(a, b) {
    var ca = a === COLORS.light ? '#fff' : '#22344f', cb = b === COLORS.light ? '#fff' : '#22344f';
    return '<svg viewBox="0 0 100 132" aria-hidden="true"><rect width="100" height="132" fill="' + a + '"></rect><rect x="50" width="50" height="132" fill="' + b + '"></rect>'
      + '<rect width="100" height="52" fill="#0a2354"></rect><path d="M-8 50L20 50 40 32 56 40 78 18H110" fill="none" stroke="#1f74f2" stroke-width="11" stroke-linejoin="round"></path>'
      + '<path d="M56 40L78 18H110" fill="none" stroke="#4fd0c2" stroke-width="11" stroke-linejoin="round"></path>'
      + '<rect x="10" y="62" width="80" height="28" rx="8" fill="' + ca + '"></rect><path d="M50 62h32a8 8 0 0 1 8 8v12a8 8 0 0 1-8 8H50z" fill="' + cb + '"></path>'
      + '<rect x="10" y="106" width="63" height="18" rx="9" fill="' + ca + '"></rect><path d="M50 106h14a9 9 0 0 1 0 18H50z" fill="' + cb + '"></path><circle cx="83" cy="115" r="9" fill="#0a58cf"></circle></svg>';
  }
  function switchHtml(on) {
    return '<span class="ui-switch' + (on ? ' on' : '') + '" aria-hidden="true"><span></span></span>';
  }
  function openAccount() {
    var who = identity();
    var s = openSheet('Cuenta y apariencia',
      '<h2>Apariencia</h2><div class="ui-note" id="uiThemeNote"></div>'
      + '<div class="ui-themes" id="uiThemes"></div>'
      + '<div class="ui-card" style="margin-top:12px">'
      + '<button type="button" class="ui-li" id="uiHide" aria-pressed="' + (window.MF_PRIVACY ? 'true' : 'false') + '"><span class="ui-b grow">Ocultar importes</span>' + switchHtml(!!window.MF_PRIVACY) + '</button>'
      + (window.MF_SPACE && (window.MF_SPACE.propio || colab()) ? '<a class="ui-li" href="./ajustes.html" id="uiAjustes"><span class="grow"><span class="ui-b">Ajustes</span><span class="ui-d">' + (colab() ? 'Avisos en el móvil y accesos' : 'Datos fiscales, colaboradores, catálogo y copia') + '</span></span>' + icon('ajustes') + '</a>' : '')
      + '<div id="uiAcctExtra"></div>'
      + '<button type="button" class="ui-li" id="uiLogout"><span class="grow"><span class="ui-b">Cerrar sesión</span>' + (who.email ? '<span class="ui-d">' + esc(who.email) + '</span>' : '') + '</span></button>'
      + '</div>'
      + '<button type="button" class="ui-cta block" id="uiDone" style="margin-top:14px">Listo</button>');
    function paint() {
      var pref = getPref(), t = html.getAttribute('data-theme');
      s.querySelector('#uiThemeNote').textContent = pref === 'auto' ? 'Sigue a tu móvil. Ahora está en ' + (t === 'dark' ? 'oscuro' : 'claro') + '.' : 'Se queda así aunque cambie tu móvil.';
      s.querySelector('#uiThemes').innerHTML = [['auto', 'Automático', COLORS.light, COLORS.dark], ['light', 'Claro', COLORS.light, COLORS.light], ['dark', 'Oscuro', COLORS.dark, COLORS.dark]]
        .map(function (x) { return '<button type="button" class="ui-theme" data-theme-pick="' + x[0] + '" aria-pressed="' + (pref === x[0]) + '">' + themeThumb(x[2], x[3]) + '<span>' + x[1] + '</span></button>'; }).join('');
    }
    paint();
    themeListeners.push(function () { if (sheetEl === s) paint(); });
    s.addEventListener('click', function (e) {
      var b = e.target.closest('[data-theme-pick]');
      if (b) setPref(b.getAttribute('data-theme-pick'));
    });
    s.querySelector('#uiHide').addEventListener('click', function () { if (window.mfPrivacyToggle) window.mfPrivacyToggle(); });
    s.querySelector('#uiDone').addEventListener('click', closeSheet);
    s.querySelector('#uiLogout').addEventListener('click', function () {
      var b = document.getElementById('logoutBtn');
      if (b) { closeSheet(); b.click(); }
      else if (typeof window.handleLogout === 'function') { closeSheet(); window.handleLogout(); }
      else location.href = './index.html#salir';
    });
    // Cada página puede añadir sus filas (p. ej. la copia de seguridad en Inicio)
    var extra = s.querySelector('#uiAcctExtra');
    accountRows.forEach(function (fn) { try { fn(extra, closeSheet); } catch (e) { console.warn('[ui] fila de cuenta', e); } });
  }
  var accountRows = [];

  function openNew() {
    var items = [['Nuevo depósito', 'caja', './depositos.html#nuevo', ''], ['Recuento', 'check', './depositos.html#abiertos', 'green'], ['Ruta de hoy', 'check', './ruta.html', 'violet']];
    var solo = depOnly() || colab();
    if (solo) items.push(['Contacto', 'persona', './contactos.html#nuevo', 'violet']);
    if (!solo) items = items.concat([['Factura', 'fact', './depositos.html#recontados', 'amber'], ['Cobro', 'euro', './tesoreria.html#cobros', 'green'],
      ['Gasto', 'gasto', './dashboard.html#gasto', 'red'], ['Contacto', 'persona', './contactos.html#nuevo', 'violet'], ['Producto', 'tag', './productos.html#nuevo', '']]);
    var s = openSheet('Crear nuevo',
      '<div class="ui-new">' + items.map(function (n) { return '<a href="' + n[2] + '"><span class="ui-ic ' + n[3] + '">' + icon(n[1]) + '</span>' + n[0] + '</a>'; }).join('')
      + '<button type="button" data-close>' + icon('cerrar') + 'Cancelar</button></div>', 'pop');
    s.querySelector('[data-close]').addEventListener('click', closeSheet);
    // Mismo destino que la página actual: no hay navegación, se atiende aquí
    s.addEventListener('click', function (e) {
      var a = e.target.closest('a[href]');
      if (!a) return;
      var url = new URL(a.href, location.href);
      if (url.pathname === location.pathname) { e.preventDefault(); closeSheet(); history.replaceState(null, '', url.hash); runHash(); }
    });
  }

  // ------------------------------------------------------------------ quién soy
  function identity() {
    var name = '', email = '';
    try {
      if (window.mfSpaces) { var own = window.mfSpaces().filter(function (s) { return s.propio; })[0]; if (own) name = own.nombre || ''; }
      for (var i = 0; i < localStorage.length && !email; i++) {
        var k = localStorage.key(i);
        if (/^sb-.*-auth-token$/.test(k)) { var s = JSON.parse(localStorage.getItem(k) || 'null'); if (s && s.currentSession) s = s.currentSession; if (s && s.user) email = s.user.email || ''; }
      }
    } catch (e) { /* sin almacenamiento */ }
    if (!name && email) name = email.split('@')[0];
    name = name ? name.charAt(0).toUpperCase() + name.slice(1).toLowerCase() : 'Cuenta';
    var parts = name.split(/[\s._-]+/).filter(Boolean);
    var ini = parts.length > 1 ? parts[0].charAt(0) + parts[1].charAt(0) : name.slice(0, 2);
    return { name: name, email: email, initials: ini.toUpperCase() };
  }
  function paintIdentity() {
    var who = identity(), n = document.getElementById('uiName'), a = document.getElementById('uiAv');
    if (n) n.textContent = who.name;
    if (a) a.textContent = who.initials;
    if (left && isRoot) left.setAttribute('aria-label', 'Cuenta de ' + who.name + ' y apariencia');
  }

  // ------------------------------------------------------------------ desplazamiento y diálogos
  function onScroll() {
    var y = window.scrollY || html.scrollTop || 0;
    var hero = document.body.classList.contains('ui-has-hero');
    var limit = hero ? (parseInt(document.body.getAttribute('data-ui-hero-h'), 10) || 200) - 90 : 12;
    var past = y > limit;
    top.classList.toggle('scrolled', past);
    top.classList.toggle('on-hero', hero && !past);
    if (past !== scrolledPast) { scrolledPast = past; if (hero) applyTheme(); }
  }
  window.addEventListener('scroll', onScroll, { passive: true });

  // Con un diálogo de la página abierto, la barra inferior se retira
  function checkModals() {
    var open = false, list = document.querySelectorAll('.modal-overlay, .sign-overlay, .ui-overlay');
    for (var i = 0; i < list.length && !open; i++) {
      var cs = getComputedStyle(list[i]);
      if (cs.display !== 'none' && cs.visibility !== 'hidden') open = true;
    }
    document.body.classList.toggle('ui-modal-open', open);
  }
  var modalTimer = null;
  function watchModals() {
    if (!window.MutationObserver) return;
    new MutationObserver(function () { clearTimeout(modalTimer); modalTimer = setTimeout(checkModals, 30); })
      .observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
    checkModals();
  }

  // ------------------------------------------------------------------ accesos (#nuevo, #cobros…) hacia funciones que ya existen
  var HASH = {
    'depositos.html': {
      nuevo: function () { clickWhenReady('btnNew'); },
      abiertos: function () { clickWhenReady('.filter-btn[data-status="abierto"], [data-ui-status="abierto"]'); },
      recontados: function () { clickWhenReady('.filter-btn[data-status="recontado"], [data-ui-status="recontado"]'); }
    },
    'contactos.html': { nuevo: function () { clickWhenReady('btnNewContact'); } },
    'productos.html': { nuevo: function () { clickWhenReady('btnNewProduct'); } },
    'index.html': { copia: function () { whenReady(function () { setTimeout(openAccount, 300); }); } },
    'tesoreria.html': {
      cobros: function () { whenReady(function () { if (typeof window.switchTab === 'function') window.switchTab('pendientes'); }); },
      formas: function () { whenReady(function () { if (typeof window.switchTab === 'function') window.switchTab('pagos'); }); },
      pagos: function () { whenReady(function () { if (typeof window.switchTab === 'function') window.switchTab('pagos'); }); }
    },
    'dashboard.html': {
      gasto: function () { whenReady(function () { var f = document.getElementById('expForm'); if (f) { f.scrollIntoView({ block: 'center' }); var i = f.querySelector('input'); if (i) i.focus(); } }); }
    },
    'index.html': { salir: function () { clickWhenReady('logoutBtn'); } }
  };
  function appReady() {
    var l = document.getElementById('loadingScreen') || document.querySelector('.loading-screen');
    if (l && getComputedStyle(l).display !== 'none' && !l.classList.contains('hidden')) return false;
    return !document.body.classList.contains('ui-loading');
  }
  function whenReady(fn) {
    var tries = 0;
    (function wait() {
      if (appReady() || ++tries > 80) { setTimeout(fn, 60); return; }
      setTimeout(wait, 120);
    })();
  }
  function clickWhenReady(sel) {
    whenReady(function () {
      var b = /^[a-zA-Z][\w-]*$/.test(sel) ? document.getElementById(sel) : document.querySelector(sel);
      if (b && getComputedStyle(b).display !== 'none' || (b && b.hasAttribute('data-ui-proxy'))) b.click();
    });
  }
  function runHash() {
    var h = (location.hash || '').replace('#', ''), map = HASH[page];
    if (!h || !map || !map[h]) return;
    // En la vista de cobros de Tesorería el # se conserva: al recargar sigues en la misma pantalla
    if (!(html.classList.contains('ui-view-cobros') && (h === 'cobros' || h === 'formas'))) { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* noop */ } }
    map[h]();
  }

  // ------------------------------------------------------------------ montaje
  document.body.insertBefore(nav, document.body.firstChild);
  document.body.insertBefore(sub, document.body.firstChild);
  document.body.insertBefore(top, document.body.firstChild);
  document.body.setAttribute('data-ui-tab', tab.id);
  applyTheme();
  onScroll();
  function ready() {
    if (depOnly()) html.classList.add('ui-dep-only');
    if (colab()) html.classList.add('ui-colab');
    if (foreign()) html.classList.add('ui-foreign');
    renderTabs();
    paintIdentity();
    watchModals();
    onScroll();
    runHash();
    setTimeout(paintIdentity, 1500);   // la lista de espacios llega del servidor un momento después
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once: true }); else ready();
  // Cambiar entre el dinero y lo pendiente de cobro dentro de Tesorería es cambiar de pantalla: se recarga
  window.addEventListener('hashchange', function () {
    var h = (location.hash || '').replace(/^#/, '');
    if (page === 'tesoreria.html' && html.classList.contains('ui-split') && (h === 'cobros' || h === 'formas') && view !== page + '#' + h) { location.reload(); return; }
    runHash();
  });

  // Aviso breve (vidrio) para las pantallas que no tienen el suyo
  var toastEl = null, toastTimer = null;
  function toast(msg, isError) {
    if (!toastEl) { toastEl = el('div', { 'class': 'ui-toast', role: 'status' }); document.body.appendChild(toastEl); }
    toastEl.textContent = msg;
    toastEl.classList.toggle('error', !!isError);
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2600);
  }

  // Importes: 1.234,56 € (con punto de millar también en 4 cifras); respeta el modo oculto
  function money(n, dec) {
    dec = dec == null ? 2 : dec;
    var txt;
    try { txt = new Intl.NumberFormat('es-ES', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: 'always' }).format(+n || 0); }
    catch (e) { txt = new Intl.NumberFormat('es-ES', { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(+n || 0); }
    txt += ' €';
    return window.mfMaskMoney ? window.mfMaskMoney(txt) : txt;
  }
  function int(n) {
    try { return new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' }).format(+n || 0); }
    catch (e) { return new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 }).format(+n || 0); }
  }

  window.MFUI = {
    icon: icon, icons: I, esc: esc, money: money, int: int,
    theme: { get: getPref, set: setPref, resolved: function () { return html.getAttribute('data-theme'); }, onChange: function (f) { themeListeners.push(f); } },
    sheet: openSheet, closeSheet: closeSheet, toast: toast, swipe: swipe, ask: ask, confirm: confirmDlg, prompt: promptDlg,
    addAccountRow: function (fn) { accountRows.push(fn); },
    setTitle: function (t) { title.textContent = t; },
    refresh: function () { onScroll(); checkModals(); applyTheme(); },
    depOnly: depOnly, colab: colab, foreign: foreign, tab: tab.id, page: page
  };
})();
