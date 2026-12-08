// Filet de sécurité : relit chez le prestataire toutes les tentatives de paiement encore PENDING
// des dernières 48 h (SumUp et Mollie). À lancer toutes les minutes pendant le gala (pg_cron) et à la main.
import { db, json, synchroniser } from "../_shared/commun.ts";

Deno.serve(async (req) => {
  if (req.headers.get("x-cle-rapprochement") !== Deno.env.get("CLE_RAPPROCHEMENT")) return json({}, 401);
  const depuis = new Date(Date.now() - 48 * 3600e3).toISOString();
  const { data, error } = await db.from("paiements")
    .select("checkout_id, fournisseur").eq("statut", "PENDING").gte("cree_le", depuis);
  if (error) return json({ erreur: error.message }, 500);
  const res: Record<string, string> = {};
  for (const { checkout_id: id, fournisseur } of data ?? []) {
    try { res[id] = await synchroniser(fournisseur, id); } catch (e) { res[id] = "erreur: " + (e as Error).message; }
  }
  return json({ verifies: Object.keys(res).length, res });
});
