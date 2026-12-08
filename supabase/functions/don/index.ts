// POST /functions/v1/don : enregistre le don, puis crée le paiement en ligne (Mollie OU SumUp) si besoin.
// Fichier AUTONOME : à coller tel quel dans Supabase › Edge Functions (nom exact « don »). Verify JWT : désactivé.
// Secrets : PAIEMENT_FOURNISSEUR (mollie | sumup), MOLLIE_API_KEY ou SUMUP_API_KEY + SUMUP_MERCHANT_CODE, SITES_AUTORISES.
// Rejouable sans risque : le même client_id renvoie toujours le même don.
import { createClient } from "jsr:@supabase/supabase-js@2";

// Clé secrète fournie automatiquement par Supabase à la fonction (rien à saisir).
const CLE_SECRETE = (() => {
  try { const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}"); if (k.default) return k.default as string; } catch { /* ancien format */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
})();
const db = createClient(Deno.env.get("SUPABASE_URL")!, CLE_SECRETE, { auth: { persistSession: false } });
type Statut = "PENDING" | "PAID" | "FAILED" | "EXPIRED";

// ---- Mollie (secret MOLLIE_API_KEY : test_… pour les essais, live_… le jour J) ----
async function mollie(path: string, init: RequestInit = {}) {
  const r = await fetch("https://api.mollie.com/v2" + path, { ...init,
    headers: { Authorization: `Bearer ${Deno.env.get("MOLLIE_API_KEY")}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Mollie ${r.status}: ${JSON.stringify(b)}`);
  return b;
}
// Statuts Mollie : open, pending, authorized, paid, canceled, expired, failed.
const statutMollie = (s: string): Statut => s === "paid" ? "PAID" : s === "expired" ? "EXPIRED" : s === "failed" || s === "canceled" ? "FAILED" : "PENDING";
const lireMollie = async (id: string) => statutMollie((await mollie(`/payments/${encodeURIComponent(id)}`)).status);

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

// Sites autorisés à appeler la fonction (secret SITES_AUTORISES, séparés par des virgules),
// ex. https://nourben.github.io,https://don-imar.pages.dev
const SITES = (Deno.env.get("SITES_AUTORISES") ?? "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
const siteAutorise = (origin: string | null) => !!origin && SITES.includes(origin.replace(/\/$/, ""));
function entetes(req: Request) {
  const o = req.headers.get("Origin");
  return { "Access-Control-Allow-Origin": siteAutorise(o) ? o! : (SITES[0] ?? "*"), Vary: "Origin",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
}
const json = (req: Request, b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...entetes(req), "Content-Type": "application/json" } });

async function creerPaiement(o: { ref: string; montant: number; reference: string; retour: string }) {
  const webhook = (n: string) => `${Deno.env.get("SUPABASE_URL")}/functions/v1/${n}`;
  const desc = `Don ${o.reference} – Soirée de solidarité Gaza`;
  if ((Deno.env.get("PAIEMENT_FOURNISSEUR") ?? "").toLowerCase() === "mollie") {
    const p = await mollie("/payments", { method: "POST", headers: { "Idempotency-Key": o.ref }, body: JSON.stringify({
      amount: { currency: "EUR", value: o.montant.toFixed(2) }, description: desc, redirectUrl: o.retour,
      webhookUrl: webhook("mollie-webhook"), metadata: { reference: o.reference, tentative: o.ref } }) });
    return { fournisseur: "mollie", id: p.id as string, url: p._links?.checkout?.href as string, statut: statutMollie(p.status) };
  }
  const c = await sumup("/checkouts", { method: "POST", body: JSON.stringify({
    checkout_reference: o.ref, amount: o.montant, currency: "EUR", merchant_code: Deno.env.get("SUMUP_MERCHANT_CODE"),
    description: desc, return_url: webhook("sumup-webhook"), redirect_url: o.retour, hosted_checkout: { enabled: true } }) });
  return { fournisseur: "sumup", id: c.id as string, url: c.hosted_checkout_url as string, statut: statutSumup(c.status ?? "PENDING") };
}

const UUID = /^[0-9a-f-]{36}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: entetes(req) });
  if (req.method !== "POST") return json(req, { erreur: "méthode" }, 405);
  const origin = req.headers.get("Origin");
  if (origin && !siteAutorise(origin)) return json(req, { erreur: "site non autorisé" }, 403);
  let d: Record<string, unknown>;
  try { d = await req.json(); } catch { return json(req, { erreur: "json" }, 400); }
  if (!UUID.test(String(d.client_id))) return json(req, { erreur: "champs" }, 400);
  const enLigne = d.nature !== "promesse" && d.moyen === "carte" && d.en_ligne === true;

  // La base revérifie tout le reste (montant, table, coordonnées…).
  const { data: reference, error } = await db.rpc("enregistrer_don", { d: { ...d, en_ligne: enLigne } });
  if (error || !reference) return json(req, { erreur: error?.message ?? "base" }, 400);
  if (!enLigne) return json(req, { reference });

  // Retour après paiement : vers le site d'où vient le donateur (GitHub ou Cloudflare), page de don + ?paiement=REF.
  const page = String(d.retour ?? "");
  const base = SITES.find((s) => page === s || page.startsWith(s + "/")) ? page.split("?")[0].split("#")[0] : (origin && siteAutorise(origin) ? origin + "/" : SITES[0] + "/");
  const retour = `${base}?paiement=${encodeURIComponent(reference)}`;

  // Renvoi du même don : on réutilise la tentative en cours si elle a moins de 25 min.
  const { data: don } = await db.from("dons").select("id, statut, montant_eur").eq("reference", reference).single();
  if (!don) return json(req, { reference, erreur_paiement: true });
  if (["valide_final", "affiche"].includes(don.statut)) return json(req, { reference, deja_paye: true });
  const { data: enCours } = await db.from("paiements").select("url").eq("don_id", don.id).eq("statut", "PENDING")
    .gte("cree_le", new Date(Date.now() - 25 * 60e3).toISOString()).order("cree_le", { ascending: false }).limit(1).maybeSingle();
  if (enCours?.url) return json(req, { reference, pay_url: enCours.url });

  try {
    const ref = `${reference}-${crypto.randomUUID().slice(0, 8)}`;
    const p = await creerPaiement({ ref, montant: Number(don.montant_eur), reference, retour });
    const { error: e } = await db.from("paiements").insert({ don_id: don.id, fournisseur: p.fournisseur, checkout_id: p.id, checkout_ref: ref, url: p.url, statut: p.statut });
    if (e) throw e;
    return json(req, { reference, pay_url: p.url });
  } catch (e) {
    console.error(e);
    // Le don est enregistré quoi qu'il arrive : le site propose alors le terminal d'un bénévole.
    return json(req, { reference, erreur_paiement: true });
  }
});
