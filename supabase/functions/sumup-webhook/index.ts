// Appelée par SumUp à chaque évolution d'un paiement. On ne fait pas confiance au contenu :
// on relit le statut chez SumUp. Répond toujours 200 vite, pour éviter les relances inutiles.
import { synchroniser } from "../_shared/sumup.ts";

Deno.serve(async (req) => {
  try {
    const b = await req.json();
    const id = b?.id ?? b?.checkout_id ?? b?.payload?.id;
    if (typeof id === "string") await synchroniser(id);
  } catch (e) {
    console.error(e); // le rattrapage (fonction « rapprocher ») corrigera
  }
  return new Response("ok");
});
