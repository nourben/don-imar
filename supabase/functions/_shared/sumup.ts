// Petit client SumUp + Supabase partagé par les fonctions.
import { createClient } from "jsr:@supabase/supabase-js@2";

export const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const API = "https://api.sumup.com/v0.1";
const KEY = () => Deno.env.get("SUMUP_API_KEY")!;

async function sumup(path: string, init: RequestInit = {}) {
  const r = await fetch(API + path, {
    ...init,
    headers: { Authorization: `Bearer ${KEY()}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`SumUp ${r.status}: ${JSON.stringify(body)}`);
  return body;
}

export function creerCheckout(checkoutRef: string, montant: number, retour: string, reference: string) {
  return sumup("/checkouts", {
    method: "POST",
    body: JSON.stringify({
      checkout_reference: checkoutRef,
      amount: montant,
      currency: "EUR",
      merchant_code: Deno.env.get("SUMUP_MERCHANT_CODE"),
      description: `Don ${reference} – Soirée de solidarité Gaza`,
      return_url: `${Deno.env.get("SUPABASE_URL")}/functions/v1/sumup-webhook`,
      redirect_url: retour,
      hosted_checkout: { enabled: true },
    }),
  });
}

export const lireCheckout = (id: string) => sumup(`/checkouts/${encodeURIComponent(id)}`);

// Source de vérité : on relit toujours le statut chez SumUp avant d'écrire.
export async function synchroniser(checkoutId: string) {
  const c = await lireCheckout(checkoutId);
  const { error } = await db.rpc("paiement_confirme", { p_checkout_id: checkoutId, p_statut: c.status });
  if (error) throw error;
  return c.status as string;
}

export const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("SITE_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
export const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
