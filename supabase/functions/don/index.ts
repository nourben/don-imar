// POST /functions/v1/don : enregistre le don, puis crée le paiement en ligne (SumUp ou Mollie) si besoin.
// Rejouable sans risque : le même client_id renvoie toujours le même don.
import { cors, db, fournisseur, fournisseurActif, json } from "../_shared/commun.ts";

const UUID = /^[0-9a-f-]{36}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ erreur: "méthode" }, 405);
  let d: Record<string, unknown>;
  try { d = await req.json(); } catch { return json({ erreur: "json" }, 400); }

  const montant = Number(d.montant);
  const promesse = d.nature === "promesse";
  if (!UUID.test(String(d.client_id)) || !(montant > 0 && montant <= 10_000_000) ||
      !["perso", "pro", "asso"].includes(String(d.type)) ||
      (!promesse && !["carte", "cheque", "especes", "virement"].includes(String(d.moyen))) ||
      (promesse && !/^\d{4}-\d{2}-\d{2}$/.test(String(d.date_promesse))) ||
      !d.prenom || !d.nom || !d.email || !d.telephone) {
    return json({ erreur: "champs" }, 400);
  }
  const enLigne = !promesse && d.moyen === "carte" && d.en_ligne === true;

  const { data: reference, error } = await db.rpc("enregistrer_don", { d: { ...d, en_ligne: enLigne } });
  if (error || !reference) { console.error(error); return json({ erreur: "base" }, 500); }

  if (!enLigne) return json({ reference });

  // Paiement en ligne. Renvoi du même don : on réutilise la tentative en cours si elle a moins de 25 min.
  const { data: don } = await db.from("dons").select("id, statut, montant_eur").eq("reference", reference).single();
  if (!don) return json({ reference, erreur_paiement: true });
  if (["valide_final", "affiche"].includes(don.statut)) return json({ reference, deja_paye: true });
  const { data: enCours } = await db.from("paiements").select("url")
    .eq("don_id", don.id).eq("statut", "PENDING")
    .gte("cree_le", new Date(Date.now() - 25 * 60e3).toISOString())
    .order("cree_le", { ascending: false }).limit(1).maybeSingle();
  if (enCours?.url) return json({ reference, pay_url: enCours.url });

  try {
    const retour = `${Deno.env.get("SITE_URL")}?ref=${encodeURIComponent(reference)}`;
    const ref = `${reference}-${crypto.randomUUID().slice(0, 8)}`;
    const nom = fournisseurActif();
    const p = await fournisseur(nom).creer({ ref, montant: Number(don.montant_eur), reference, retour });
    const { error: e } = await db.from("paiements").insert({
      don_id: don.id, fournisseur: nom, checkout_id: p.id, checkout_ref: ref, url: p.url, statut: p.statut,
    });
    if (e) throw e;
    return json({ reference, pay_url: p.url });
  } catch (e) {
    console.error(e);
    // Le don est enregistré quoi qu'il arrive : le site propose alors le terminal d'un bénévole.
    return json({ reference, erreur_paiement: true });
  }
});
