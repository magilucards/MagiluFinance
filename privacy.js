// Magilu Finance · Modo oculto
// Cambia las cifras de dinero por asteriscos para poder enseñar la app sin mostrar números.
// Se recuerda por dispositivo (localStorage). Solo afecta a lo que se ve en pantalla:
// nunca a los PDF, a Holded ni a los datos guardados.
(function () {
  'use strict';
  var KEY = 'mf_privacy';
  var on = false;
  try { on = localStorage.getItem(KEY) === '1'; } catch (e) { /* sin almacenamiento: modo normal */ }

  window.MF_PRIVACY = on;
  document.documentElement.classList.toggle('privacy', on);

  // Devuelve el texto tal cual o, en modo oculto, asteriscos
  window.mfMask = function (text) { return on ? '****' : text; };
  window.mfMaskMoney = function (text) { return on ? '**** €' : text; };

  function toggle() {
    try { localStorage.setItem(KEY, on ? '0' : '1'); } catch (e) { return; }
    location.reload();
  }
  window.mfPrivacyToggle = toggle;   // también desde la hoja de cuenta (ui.js)

  // Botón de ojo en el elemento marcado con data-privacy-slot
  document.addEventListener('DOMContentLoaded', function () {
    var slot = document.querySelector('[data-privacy-slot]');
    if (!slot) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'mf-privacy-btn' + (on ? ' active' : '');
    b.title = on ? 'Mostrar cifras' : 'Ocultar cifras (modo oculto)';
    b.setAttribute('aria-label', b.title);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.innerHTML = '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
      + '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"></path><circle cx="12" cy="12" r="2.8"></circle>'
      + (on ? '<path d="M4 4l16 16"></path>' : '') + '</svg>';
    b.addEventListener('click', toggle);
    slot.appendChild(b);
  });

  // Estilo del botón (igual en todas las pantallas; los colores salen de ui.css)
  var css = '.mf-privacy-btn{background:transparent;border:0;color:var(--text-dim,currentColor);border-radius:22px;'
    + 'min-width:44px;height:44px;padding:0;line-height:1;cursor:pointer;display:inline-grid;place-items:center}'
    + '.mf-privacy-btn.active{color:var(--amber-bright,currentColor)}';
  var st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);
})();
