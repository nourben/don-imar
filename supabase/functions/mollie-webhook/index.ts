// Appelée par Mollie (POST formulaire id=tr_…). On relit le paiement chez Mollie avant d'écrire.
// En cas d'échec on répond 500 : Mollie relancera (jusqu'à 10 fois sur ~26 h), en plus de « rapprocher ».
import { synchroniser } from "../_shared/commun.ts";

Deno.serve(async (req) => {
  let id: unknown;
  try { id = (await req.formData()).get("id"); } catch { /* corps illisible */ }
  if (typeof id !== "string" || !/^tr_\w+$/.test(id)) return new Response("ok"); // inconnu : on ignore
  try {
    await synchroniser("mollie", id);
    return new Response("ok");
  } catch (e) {
    console.error(e);
    return new Response("erreur", { status: 500 });
  }
});
