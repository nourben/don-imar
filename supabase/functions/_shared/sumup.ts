// SumUp Hosted Checkout. Secrets : SUMUP_API_KEY, SUMUP_MERCHANT_CODE.
// Webhook : POST JSON {event_type, id} sur return_url, sans signature, relances 1 min / 5 min / 20 min / 2 h.
import type { Paiement, Statut } from "./commun.ts";

const API = "https://api.sumup.com/v0.1";

async function appel(path: string, init: RequestInit = {}) {
  const r = await fetch(API + path, {
    ...init,
    headers: { Authorization: `Bearer ${Deno.env.get("SUMUP_API_KEY")}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`SumUp ${r.status}: ${JSON.stringify(body)}`);
  return body;
}

const normaliser = (s: string): Statut =>
  s === "PAID" ? "PAID" : s === "FAILED" ? "FAILED" : s === "EXPIRED" ? "EXPIRED" : "PENDING";

export async function creer(o: { ref: string; montant: number; reference: string; retour: string }): Promise<Paiement> {
  const c = await appel("/checkouts", {
    method: "POST",
    body: JSON.stringify({
      checkout_reference: o.ref,
      amount: o.montant,
      currency: "EUR",
      merchant_code: Deno.env.get("SUMUP_MERCHANT_CODE"),
      description: `Don ${o.reference} – Soirée de solidarité Gaza`,
      return_url: `${Deno.env.get("SUPABASE_URL")}/functions/v1/sumup-webhook`,
      redirect_url: o.retour,
      hosted_checkout: { enabled: true },
    }),
  });
  return { id: c.id, url: c.hosted_checkout_url, statut: normaliser(c.status ?? "PENDING") };
}

export async function lire(id: string): Promise<Statut> {
  const c = await appel(`/checkouts/${encodeURIComponent(id)}`);
  return normaliser(c.status);
}
