// Appelée par SumUp (POST JSON {event_type, id}) à chaque changement d'un paiement.
// Fichier AUTONOME (nom exact « sumup-webhook »). Verify JWT : désactivé. Secrets : SUMUP_API_KEY.
// On ne croit pas l'appel : on relit le paiement chez SumUp. Répond toujours 200 vite ; « rapprocher » rattrape au besoin.
import { createClient } from "jsr:@supabase/supabase-js@2";

// Clé secrète fournie automatiquement par Supabase à la fonction (rien à saisir).
const CLE_SECRETE = (() => {
  try { const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}"); if (k.default) return k.default as string; } catch { /* ancien format */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
})();
const db = createClient(Deno.env.get("SUPABASE_URL")!, CLE_SECRETE, { auth: { persistSession: false } });
type Statut = "PENDING" | "PAID" | "FAILED" | "EXPIRED";

// ---- SumUp (secrets SUMUP_API_KEY, SUMUP_MERCHANT_CODE) ----
async function sumup(path: string, init: RequestInit = {}) {
  const r = await fetch("https://api.sumup.com/v0.1" + path, { ...init,
    headers: { Authorization: `Bearer ${Deno.env.get("SUMUP_API_KEY")}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`SumUp ${r.status}: ${JSON.stringify(b)}`);
  return b;
}
const statutSumup = (s: string): Statut => s === "PAID" ? "PAID" : s === "FAILED" ? "FAILED" : s === "EXPIRED" ? "EXPIRED" : "PENDING";
const lireSumup = async (id: string) => statutSumup((await sumup(`/checkouts/${encodeURIComponent(id)}`)).status);
const lireMollie = async (_id: string): Promise<Statut> => { throw new Error("Mollie non utilisé ici"); };

// Source de vérité : on relit toujours le paiement chez le prestataire, puis on l'écrit en base.
async function synchroniser(fournisseur: string, id: string): Promise<Statut> {
  const statut = fournisseur === "mollie" ? await lireMollie(id) : await lireSumup(id);
  const { error } = await db.rpc("paiement_confirme", { p_checkout_id: id, p_statut: statut });
  if (error) throw error;
  return statut;
}

Deno.serve(async (req) => {
  try {
    const b = await req.json();
    const id = b?.id ?? b?.checkout_id ?? b?.payload?.id;
    if (typeof id === "string") await synchroniser("sumup", id);
  } catch (e) { console.error(e); }
  return new Response("ok");
});
