// Filet de sécurité : relit chez Mollie / SumUp les paiements encore « en attente » (si un webhook s'est perdu).
// Fichier AUTONOME (nom exact « rapprocher »). Verify JWT : désactivé (le contrôle est fait ici). Pas de secret propre.
// Deux appelants, aucun réglage à faire :
//  1. le donateur qui revient sur la page de don après avoir payé : { reference, client_id } → vérifie SON paiement ;
//  2. les pages suivi et régie ouvertes par l'équipe (connectée) : toutes les minutes → vérifie tous les paiements en attente (48 h),
//     une seule fois par minute au total, quel que soit le nombre d'appareils ouverts.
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

// Source de vérité : on relit toujours le paiement chez le prestataire, puis on l'écrit en base.
async function synchroniser(fournisseur: string, id: string): Promise<Statut> {
  const statut = fournisseur === "mollie" ? await lireMollie(id) : await lireSumup(id);
  const { error } = await db.rpc("paiement_confirme", { p_checkout_id: id, p_statut: statut });
  if (error) throw error;
  return statut;
}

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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: entetes(req) });
  let b: { reference?: string; client_id?: string } = {};
  try { b = await req.json(); } catch { /* corps vide */ }

  // Membre de l'équipe connecté ?
  const jeton = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  let equipe = false;
  if (jeton.split(".").length === 3) {
    const { data } = await db.auth.getUser(jeton);
    if (data?.user) { const { data: p } = await db.from("profils").select("role").eq("user_id", data.user.id).maybeSingle(); equipe = !!p?.role; }
  }

  let q = db.from("paiements").select("checkout_id, fournisseur, don_id").eq("statut", "PENDING")
    .gte("cree_le", new Date(Date.now() - 48 * 3600e3).toISOString());
  let donId: number | null = null;
  if (equipe) {
    // Plusieurs appareils de l'équipe appellent toutes les minutes : un seul fait réellement la vérification.
    const { data: tour } = await db.rpc("prendre_tour_rapprochement");
    if (!tour) return json(req, { verifies: 0, deja_fait: true });
    // Le webhook arrive normalement en quelques secondes : on ne relit que les paiements de plus d'une minute.
    q = q.lte("cree_le", new Date(Date.now() - 60e3).toISOString());
  } else {
    // Donateur : il doit prouver que c'est son don (client_id, connu seulement de son téléphone).
    if (!b.reference || !/^[0-9a-f-]{36}$/i.test(String(b.client_id))) return json(req, { erreur: "non autorisé" }, 401);
    const { data: d } = await db.from("dons").select("id").eq("reference", b.reference).eq("client_id", b.client_id).maybeSingle();
    if (!d) return json(req, { erreur: "introuvable" }, 404);
    donId = d.id; q = q.eq("don_id", d.id);
  }
  const { data, error } = await q;
  if (error) return json(req, { erreur: error.message }, 500);
  const res: Record<string, string> = {};
  for (const p of data ?? []) {
    try { res[p.checkout_id] = await synchroniser(p.fournisseur, p.checkout_id); } catch (e) { res[p.checkout_id] = "erreur: " + (e as Error).message; }
  }
  if (donId !== null) {
    const { data: d } = await db.from("dons").select("statut").eq("id", donId).single();
    return json(req, { paye: ["valide_final", "affiche"].includes(d?.statut ?? ""), statut: d?.statut });
  }
  return json(req, { verifies: Object.keys(res).length, res });
});
