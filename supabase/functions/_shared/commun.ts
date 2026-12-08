// Socle partagé par les fonctions serveur : base (clé service), CORS, choix du prestataire de paiement.
// Le prestataire carte en ligne (SumUp OU Mollie) se choisit avec le secret PAIEMENT_FOURNISSEUR.
// Les deux exposent la même interface ; le reste du code ne sait pas lequel est utilisé.
import { createClient } from "jsr:@supabase/supabase-js@2";
import * as sumup from "./sumup.ts";
import * as mollie from "./mollie.ts";

// Clé secrète fournie automatiquement par Supabase (nouveau format SUPABASE_SECRET_KEYS, sinon l'ancien).
const CLE_SECRETE = (() => {
  try { const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}"); if (k.default) return k.default as string; } catch { /* ancien format */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
})();
export const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  CLE_SECRETE,
  { auth: { persistSession: false } },
);

// Statut commun à tous les prestataires (c'est lui qui est stocké dans paiements.statut).
export type Statut = "PENDING" | "PAID" | "FAILED" | "EXPIRED";
export interface Paiement { id: string; url: string; statut: Statut }
export interface Fournisseur {
  creer(o: { ref: string; montant: number; reference: string; retour: string }): Promise<Paiement>;
  lire(id: string): Promise<Statut>;
}
export type NomFournisseur = "sumup" | "mollie";
const FOURNISSEURS: Record<NomFournisseur, Fournisseur> = { sumup, mollie };

export function fournisseurActif(): NomFournisseur {
  const n = (Deno.env.get("PAIEMENT_FOURNISSEUR") ?? "sumup").toLowerCase();
  if (n !== "sumup" && n !== "mollie") throw new Error(`PAIEMENT_FOURNISSEUR inconnu : ${n}`);
  return n;
}
export const fournisseur = (n: NomFournisseur) => FOURNISSEURS[n];

// Source de vérité : on relit toujours le statut chez le prestataire avant d'écrire.
export async function synchroniser(nom: NomFournisseur, id: string): Promise<Statut> {
  const statut = await fournisseur(nom).lire(id);
  const { error } = await db.rpc("paiement_confirme", { p_checkout_id: id, p_statut: statut });
  if (error) throw error;
  return statut;
}

export const urlFonction = (nom: string) => `${Deno.env.get("SUPABASE_URL")}/functions/v1/${nom}`;
export const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("SITE_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
export const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
