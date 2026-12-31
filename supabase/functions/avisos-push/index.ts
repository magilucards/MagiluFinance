// Magilu Finance · avisos por notificación push (Web Push).
//  - op "clave":   devuelve la clave pública para suscribir el móvil.
//  - op "probar":  envía una notificación de prueba a los móviles de quien llama (con su sesión).
//  - op "evento":  la lanza la base de datos (cabecera x-cron-key) para avisar al momento a una persona.
//  - op "diario":  la llama el servidor una vez al día (cabecera x-cron-key): calcula los avisos de cada
//                  persona suscrita y solo notifica los que son nuevos desde la última vez.
// Las claves (VAPID y la del cron) viven en la tabla push_config, a la que solo llega el servidor.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import mfPagos from "./pagos-calc.js";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-cron-key", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const VISITA_DIAS = 90;

async function config(): Promise<Record<string, string>> {
  const { data, error } = await admin.from("push_config").select("clave,valor");
  if (error) throw error;
  const c: Record<string, string> = {};
  (data || []).forEach((r: any) => { c[r.clave] = r.valor; });
  if (!c.vapid_public || !c.vapid_private) {
    const k = webpush.generateVAPIDKeys();
    // Si dos llamadas coinciden, gana la primera: se vuelve a leer lo guardado
    await admin.from("push_config").upsert([{ clave: "vapid_public", valor: k.publicKey }, { clave: "vapid_private", valor: k.privateKey }], { onConflict: "clave", ignoreDuplicates: true });
    return await config();
  }
  return c;
}

const eur = (n: number) => new Intl.NumberFormat("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n || 0) + " €";
const hoyMadrid = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
const dias = (a: string, b: string) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
const plural = (n: number, uno: string, varios: string) => n + " " + (n === 1 ? uno : varios);

type Aviso = { p: number; k: string; t: string };
// Los mismos avisos que la tarjeta de Inicio (menos el de liquidaciones, que solo sale en la app)
async function avisosDe(uid: string): Promise<Aviso[]> {
  const hoy = hoyMadrid(), en3 = mfPagos.addDays(hoy, 3), out: Aviso[] = [];
  const cuando = (f: string) => f === hoy ? "hoy" : f === mfPagos.addDays(hoy, 1) ? "mañana" : "el " + f.slice(8, 10) + "/" + f.slice(5, 7);
  const [debts, fixed, accounts, cobros, deps] = await Promise.all([
    admin.from("debts").select("*").eq("user_id", uid).limit(500),
    admin.from("fixed_expenses").select("*").eq("user_id", uid).limit(1000),
    admin.from("accounts").select("id,label,bank,kind,balance,credit_limit").eq("user_id", uid),
    admin.from("pending_collections").select("id,amount,expected_date").eq("user_id", uid).eq("status", "pendiente").limit(5000),
    admin.from("deposits").select("id,client_id,delivery_date,clients(legal_name,commercial_name,visita_dias)").eq("user_id", uid).eq("status", "abierto").limit(5000),
  ]);
  if (!debts.error && !fixed.error) {
    const ev = mfPagos.eventos(debts.data, fixed.data, hoy, 30);
    mfPagos.porCuenta(ev, accounts.error ? [] : accounts.data, hoy).filter((c: any) => c.falta).slice(0, 2)
      .forEach((c: any) => out.push({ p: 0, k: "saldo|" + (c.id || "-") + "|" + c.falta.fecha, t: "Falta saldo en " + ((c.cuenta && c.cuenta.label) || "una cuenta") + " para lo que se cobra " + cuando(c.falta.fecha) }));
    ev.filter((e: any) => e.fecha <= en3).forEach((e: any) => out.push({ p: 1, k: "recibo|" + e.tipo + "|" + e.id + "|" + e.fecha, t: "Vence " + cuando(e.fecha) + ": " + e.concepto + " · " + eur(e.importe) }));
  }
  if (!cobros.error) {
    const pc = cobros.data || [], suma = (l: any[]) => eur(l.reduce((s, p) => s + (parseFloat(p.amount) || 0), 0));
    const pasados = pc.filter((p: any) => p.expected_date && p.expected_date < hoy), entran = pc.filter((p: any) => p.expected_date && p.expected_date >= hoy && p.expected_date <= en3);
    // Un cobro pasado avisa una vez (al pasarse); uno que entra, una vez
    pasados.forEach((p: any) => out.push({ p: 2, k: "pasado|" + p.id, t: "" }));
    entran.forEach((p: any) => out.push({ p: 2, k: "entra|" + p.id, t: "" }));
    if (pasados.length) out.push({ p: 2, k: "", t: plural(pasados.length, "cobro con la fecha pasada", "cobros con la fecha pasada") + " · " + suma(pasados) });
    if (entran.length) out.push({ p: 2, k: "", t: plural(entran.length, "cobro entra", "cobros entran") + " en 3 días · " + suma(entran) });
  }
  if (!deps.error) {
    const v = (deps.data || []).filter((d: any) => d.delivery_date && dias(d.delivery_date, hoy) > ((d.clients && +d.clients.visita_dias) || VISITA_DIAS));
    v.forEach((d: any) => out.push({ p: 3, k: "visita|" + d.id, t: "" }));
    if (v.length) { const c = v[0].clients || {}; out.push({ p: 3, k: "", t: plural(v.length, "tienda con la visita pasada", "tiendas con la visita pasada") + (v.length === 1 ? ": " + (c.commercial_name || c.legal_name || "") : "") }); }
  }
  return out;
}

async function enviar(c: Record<string, string>, uid: string, payload: Record<string, unknown>) {
  webpush.setVapidDetails("https://magilucards.github.io/MagiluFinance/", c.vapid_public, c.vapid_private);
  const { data: subs } = await admin.from("push_subs").select("id,endpoint,p256dh,auth").eq("user_id", uid);
  let ok = 0, mal = 0; const errores: string[] = [];
  for (const s of subs || []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 43200, urgency: "normal" });
      ok++; await admin.from("push_subs").update({ ultimo_ok: new Date().toISOString() }).eq("id", s.id);
    } catch (e: any) {
      mal++; errores.push(String(e && (e.statusCode || e.message)));
      // 404/410: el móvil ya no tiene esa suscripción; se borra
      if (e && (e.statusCode === 404 || e.statusCode === 410)) await admin.from("push_subs").delete().eq("id", s.id);
    }
  }
  return { ok, mal, errores };
}

async function diario(c: Record<string, string>, simular: boolean) {
  const { data: subs } = await admin.from("push_subs").select("user_id");
  // El resumen diario es solo para dueños: a un colaborador se le avisa al momento (liquidación, ruta), no de finanzas
  const { data: cols } = await admin.from("app_members").select("user_id").eq("role", "depositos");
  const esColab = new Set((cols || []).map((m: any) => m.user_id));
  const uids = [...new Set((subs || []).map((s: any) => s.user_id))].filter((u) => !esColab.has(u)), res: unknown[] = [];
  for (const uid of uids) {
    try {
      const av = await avisosDe(uid), claves = av.filter((a) => a.k).map((a) => a.k), textos = av.filter((a) => a.t).sort((a, b) => a.p - b.p);
      const { data: est } = await admin.from("push_estado").select("claves").eq("user_id", uid).maybeSingle();
      const antes: string[] = (est && est.claves) || [], nuevas = claves.filter((k) => antes.indexOf(k) < 0);
      // Solo los textos de los grupos que traen algo nuevo
      const grupos = new Set(nuevas.map((k) => k.split("|")[0]));
      const G: Record<number, string[]> = { 0: ["saldo"], 1: ["recibo"], 2: ["pasado", "entra"], 3: ["visita"] };
      const lineas = textos.filter((a) => (G[a.p] || []).some((g) => grupos.has(g)) && (a.k === "" || nuevas.indexOf(a.k) >= 0)).map((a) => a.t);
      let r: unknown = null;
      if (nuevas.length && lineas.length && !simular) {
        r = await enviar(c, uid, { title: lineas.length === 1 ? "Magilu Finance" : lineas.length + " avisos nuevos", body: lineas.slice(0, 4).join("\n") + (lineas.length > 4 ? "\n…" : ""), badge: lineas.length, url: "./index.html" });
      }
      if (!simular) await admin.from("push_estado").upsert({ user_id: uid, claves, enviado_at: new Date().toISOString() }, { onConflict: "user_id" });
      res.push({ avisos: textos.length, nuevos: lineas.length, envio: r });
    } catch (e: any) { res.push({ error: String(e && e.message) }); }
  }
  return { personas: uids.length, res };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "Método no admitido" }, 405);
  try {
    const body = await req.json().catch(() => ({})), op = String(body.op || ""), c = await config();
    if (op === "clave") return json({ publicKey: c.vapid_public });
    if (op === "diario") {
      if (!c.cron_key || req.headers.get("x-cron-key") !== c.cron_key) return json({ error: "No autorizado" }, 401);
      return json(await diario(c, body.simular === true));
    }
    if (op === "evento") {
      // La lanza la base de datos al cerrar o pagar una liquidación y al asignar una ruta
      if (!c.cron_key || req.headers.get("x-cron-key") !== c.cron_key) return json({ error: "No autorizado" }, 401);
      if (!body.uid || !body.title) return json({ error: "Faltan datos" }, 400);
      return json(await enviar(c, String(body.uid), { title: String(body.title).slice(0, 120), body: String(body.body || "").slice(0, 300), badge: 1, url: String(body.url || "./index.html") }));
    }
    if (op === "probar") {
      const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      const { data, error } = await admin.auth.getUser(token);
      if (error || !data || !data.user) return json({ error: "No autenticado" }, 401);
      const r = await enviar(c, data.user.id, { title: "Magilu Finance", body: "Las notificaciones funcionan. Así te llegarán los avisos.", badge: 1, url: "./index.html" });
      return json(r);
    }
    return json({ error: "Operación desconocida" }, 400);
  } catch (e: any) {
    return json({ error: String(e && e.message || e) }, 500);
  }
});
