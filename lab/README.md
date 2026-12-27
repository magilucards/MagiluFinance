# Magilu · LAB (modo demo)

Rama `ui-glass`: laboratorio de interfaz (rediseño). **No es la app oficial y no está conectada a nada real.**

## Desconexión
- Las páginas del LAB no cargan el SDK de Supabase: cargan `lab/demo-data.js` + `lab/demo-backend.js`,
  un cliente falso con la misma API que usa la app (select/insert/update/delete, filtros, rpc, auth).
- Los datos son ficticios y viven en el navegador (localStorage). Cada dispositivo tiene los suyos.
- Holded solo se usaba a través de funciones de Supabase (`holded_emit_invoice`, `holded_send_invoice`,
  `holded_pay_invoice`): en la demo devuelven un aviso de «no disponible».
- Candado extra: la CSP de cada página tiene `connect-src 'self'`, así que el navegador bloquea
  cualquier conexión a Supabase/Holded aunque quedara algún hueco.
- Login: cualquier email y contraseña. Con un email que empiece por `jp` se entra como JP (colaborador);
  con cualquier otro, como TOMÁS (dueño). Tocar la franja superior reinicia los datos de prueba.
- Espacios: TOMÁS tiene acceso completo al espacio de JP; JP solo a los Depósitos de TOMÁS (sin costes).
- Cualquier `fetch` a Supabase u Holded se atiende en el navegador (p. ej. `mf_spaces` de `space.js`).

## Identidad
- `lab.js`: franja fija "LAB · modo demo" y avisos marcados como demo.
- Holded NO funciona en la demo (aviso claro). «✓ Marcar facturado» simula la factura sin Holded.
- `manifest.json` + iconos: PWA "Magilu" con el logo de Magilu.

## Pasar cambios a la oficial
Se lleva a `main` solo el cambio de diseño concreto (cherry-pick), nunca la carpeta `lab/`,
el cambio de CSP ni la sustitución del SDK.
