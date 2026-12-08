// Appelée par SumUp à chaque évolution d'un paiement. On ne fait pas confiance au contenu :
// on relit le statut chez SumUp. Répond toujours 200 vite (le rattrapage « rapprocher » corrige au besoin).
import { synchroniser } from "../_shared/commun.ts";

Deno.serve(async (req) => {
  try {
    const b = await req.json();
    const id = b?.id ?? b?.checkout_id ?? b?.payload?.id;
    if (typeof id === "string") await synchroniser("sumup", id);
  } catch (e) {
    console.error(e);
  }
  return new Response("ok");
});
