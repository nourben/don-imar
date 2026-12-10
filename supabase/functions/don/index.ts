// POST /functions/v1/don : enregistre le don, puis crée le paiement en ligne Mollie (carte bancaire ou PayPal) si besoin.
// Fichier AUTONOME : à coller tel quel dans Supabase › Edge Functions (nom exact « don »). Verify JWT : désactivé.
// Secrets : MOLLIE_API_KEY_TEST, MOLLIE_API_KEY_LIVE, SITES_AUTORISES.
// Rejouable sans risque : le même client_id renvoie toujours le même don.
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

// Sites autorisés à appeler la fonction (secret SITES_AUTORISES, séparés par des virgules),
// ex. https://nourben.github.io,https://gala-imar.pages.dev
const SITES = (Deno.env.get("SITES_AUTORISES") ?? "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
const siteAutorise = (origin: string | null) => !!origin && SITES.includes(origin.replace(/\/$/, ""));
function entetes(req: Request) {
  const o = req.headers.get("Origin");
  return { "Access-Control-Allow-Origin": siteAutorise(o) ? o! : (SITES[0] ?? "*"), Vary: "Origin",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
}
const json = (req: Request, b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...entetes(req), "Content-Type": "application/json" } });

// Méthode imposée sur la page Mollie : carte bancaire (Apple Pay / Google Pay selon l'appareil) ou PayPal.
async function creerPaiement(o: { ref: string; montant: number; reference: string; retour: string; methode: "creditcard" | "paypal"; mode: Mode }) {
  const p = await mollie("/payments", { method: "POST", headers: { "Idempotency-Key": o.ref }, body: JSON.stringify({
    amount: { currency: "EUR", value: o.montant.toFixed(2) }, description: `Don ${o.reference} – Soirée de solidarité Gaza`,
    redirectUrl: o.retour, webhookUrl: `${Deno.env.get("SUPABASE_URL")}/functions/v1/mollie-webhook`,
    // Carte en ligne : la page Mollie propose carte bancaire, Apple Pay (appareils Apple), Google Pay (inclus dans « creditcard »)
    // et PayPal, s'ils sont activés dans le tableau de bord Mollie.
    method: o.methode === "paypal" ? "paypal" : ["creditcard", "applepay", "paypal"], locale: "fr_FR",
    metadata: { reference: o.reference, tentative: o.ref } }) }, o.mode);
  return { id: p.id as string, url: p._links?.checkout?.href as string, statut: statutMollie(p.status) };
}

const UUID = /^[0-9a-f-]{36}$/i;

// ---- Test live privé : seul le compte propriétaire peut payer en ligne (clé live), les autres passent au terminal. ----
const PROPRIO = "nour.benharkat@gmail.com";
async function estProprio(req: Request): Promise<boolean> {
  const jeton = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jeton || !jeton.startsWith("eyJ")) return false;   // pas de session (clé publique seule)
  const { data } = await db.auth.getUser(jeton);
  return (data?.user?.email ?? "").toLowerCase() === PROPRIO;
}
// Moyens de paiement actifs chez Mollie pour chaque clé (diagnostic dans la page admin, propriétaire seulement).
async function moyensMollie() {
  const res: Record<string, unknown> = {};
  for (const m of ["test", "live"] as Mode[]) {
    try {
      const r = await mollie("/methods?includeWallets=applepay&resource=payments&locale=fr_FR&amount%5Bvalue%5D=20.00&amount%5Bcurrency%5D=EUR", {}, m);
      res[m] = (r._embedded?.methods ?? []).map((x: { id: string; description: string }) => ({ id: x.id, nom: x.description }));
    } catch (e) { res[m] = { erreur: String((e as Error).message ?? e).slice(0, 300) }; }
  }
  return res;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: entetes(req) });
  if (req.method !== "POST") return json(req, { erreur: "méthode" }, 405);
  const origin = req.headers.get("Origin");
  if (origin && !siteAutorise(origin)) return json(req, { erreur: "site non autorisé" }, 403);
  let d: Record<string, unknown>;
  try { d = await req.json(); } catch { return json(req, { erreur: "json" }, 400); }
  if (d.action === "moyens") {
    if (!(await estProprio(req))) return json(req, { erreur: "Réservé au compte propriétaire" }, 403);
    return json(req, await moyensMollie());
  }
  if (!UUID.test(String(d.client_id))) return json(req, { erreur: "champs" }, 400);
  // Paiement en ligne activé dans la page admin ? (sinon le don part au terminal d'un bénévole)
  const { data: rg } = await db.from("reglages").select("paiement_en_ligne, paiement_mode, paiement_prive_jusqua").limit(1).maybeSingle();
  const demande = d.nature !== "promesse" && (d.moyen === "carte" || d.moyen === "paypal") && d.en_ligne === true;
  // Test live privé actif : clé live, et paiement en ligne accepté uniquement pour le compte propriétaire connecté.
  const prive = !!rg?.paiement_prive_jusqua && new Date(rg.paiement_prive_jusqua).getTime() > Date.now();
  const mode: Mode = prive || rg?.paiement_mode === "live" ? "live" : "test";
  const enLigne = demande && (prive ? await estProprio(req) : rg?.paiement_en_ligne === true);
  // Paiement en ligne coupé entre-temps dans l'admin : rien n'est enregistré, le donateur choisit un autre moyen.
  if (demande && !enLigne) return json(req, { indisponible: true });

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
  if (!don) return json(req, { reference, indisponible: true });
  if (["valide_final", "affiche"].includes(don.statut)) return json(req, { reference, deja_paye: true });
  const { data: enCours } = await db.from("paiements").select("url").eq("don_id", don.id).eq("statut", "PENDING").eq("mode", mode)
    .gte("cree_le", new Date(Date.now() - 25 * 60e3).toISOString()).order("cree_le", { ascending: false }).limit(1).maybeSingle();
  if (enCours?.url) return json(req, { reference, pay_url: enCours.url });

  try {
    const ref = `${reference}-${crypto.randomUUID().slice(0, 8)}`;
    const p = await creerPaiement({ ref, montant: Number(don.montant_eur), reference, retour, methode: d.moyen === "paypal" ? "paypal" : "creditcard", mode });
    const { error: e } = await db.from("paiements").insert({ don_id: don.id, fournisseur: "mollie", mode, checkout_id: p.id, checkout_ref: ref, url: p.url, statut: p.statut });
    if (e) throw e;
    return json(req, { reference, pay_url: p.url, mode });
  } catch (e) {
    console.error(e);
    // Paiement en ligne impossible (clé Mollie absente ou invalide, Mollie injoignable…) : le don n'est PAS enregistré
    // (statut « paiement_echoue », caché partout). Le site grise le paiement en ligne et propose le terminal,
    // un autre moyen de paiement, ou de ne pas donner ; le même don est alors repris (même client_id).
    await db.from("dons").update({ statut: "paiement_echoue" }).eq("id", don.id).eq("statut", "attente_paiement");
    return json(req, { reference, indisponible: true });
  }
});
