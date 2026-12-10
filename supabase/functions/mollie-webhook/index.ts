// Appelée par Mollie (POST formulaire id=tr_…) à chaque changement d'un paiement.
// Fichier AUTONOME (nom exact « mollie-webhook »). Verify JWT : désactivé. Secrets : MOLLIE_API_KEY_TEST, MOLLIE_API_KEY_LIVE.
// On ne croit pas l'appel : on relit le paiement chez Mollie. En cas d'échec on répond 500 et Mollie relance (10 fois sur ~26 h).
import { createClient } from "jsr:@supabase/supabase-js@2";

// Clé secrète fournie automatiquement par Supabase à la fonction (rien à saisir).
const CLE_SECRETE = (() => {
  try { const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}"); if (k.default) return k.default as string; } catch { /* ancien format */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
})();
const db = createClient(Deno.env.get("SUPABASE_URL")!, CLE_SECRETE, { auth: { persistSession: false } });
type Statut = "PENDING" | "PAID" | "FAILED" | "EXPIRED";

// ---- Mollie : deux secrets, MOLLIE_API_KEY_TEST (test_…) et MOLLIE_API_KEY_LIVE (live_…). ----
// Le mode (test = faux paiements, live = réel) se choisit dans la page admin (reglages.paiement_mode).
// Ancien secret unique MOLLIE_API_KEY : encore accepté s'il correspond au mode.
type Mode = "test" | "live";
function cleMollie(mode: Mode): string {
  const k = (Deno.env.get(mode === "live" ? "MOLLIE_API_KEY_LIVE" : "MOLLIE_API_KEY_TEST") ?? "").trim()
    || (Deno.env.get("MOLLIE_API_KEY") ?? "").trim();
  if (!k.startsWith(mode + "_")) throw new Error(`Clé Mollie ${mode} absente (secret MOLLIE_API_KEY_${mode.toUpperCase()})`);
  return k;
}
async function mollie(path: string, init: RequestInit = {}, mode: Mode = "test") {
  const r = await fetch("https://api.mollie.com/v2" + path, { ...init,
    headers: { Authorization: `Bearer ${cleMollie(mode)}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Mollie ${r.status}: ${JSON.stringify(b)}`);
  return b;
}
// Statuts Mollie : open, pending, authorized, paid, canceled, expired, failed.
const statutMollie = (s: string): Statut => s === "paid" ? "PAID" : s === "expired" ? "EXPIRED" : s === "failed" || s === "canceled" ? "FAILED" : "PENDING";

// Source de vérité : on relit toujours le paiement chez le prestataire, puis on l'écrit en base.
async function synchroniser(id: string): Promise<Statut> {
  // Le paiement est relu avec la clé du mode dans lequel il a été créé (test ou live).
  const { data: pa } = await db.from("paiements").select("don_id, mode").eq("checkout_id", id).maybeSingle();
  const mode: Mode = pa?.mode === "live" ? "live" : "test";
  const pm = await mollie(`/payments/${encodeURIComponent(id)}`, {}, mode);
  const statut = statutMollie(pm.status);
  // Le donateur a choisi PayPal sur la page Mollie : on l'indique sur le don (moyen « paypal » au lieu de « carte »).
  if (statut === "PAID" && pm.method === "paypal" && pa?.don_id) await db.from("dons").update({ moyen: "paypal" }).eq("id", pa.don_id).eq("moyen", "carte");
  const { error } = await db.rpc("paiement_confirme", { p_checkout_id: id, p_statut: statut });
  if (error) throw error;
  return statut;
}

Deno.serve(async (req) => {
  let id: unknown;
  try { id = (await req.formData()).get("id"); } catch { /* corps illisible */ }
  if (typeof id !== "string" || !/^tr_\w+$/.test(id)) return new Response("ok");
  try { await synchroniser(id); return new Response("ok"); }
  catch (e) { console.error(e); return new Response("erreur", { status: 500 }); }
});
