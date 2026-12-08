// Mollie Payments API v2. Secret : MOLLIE_API_KEY (test_… pour les essais, live_… le jour J).
// Webhook « classique » : POST application/x-www-form-urlencoded avec seulement id=tr_…,
// sans signature : on relit TOUJOURS le paiement via GET /v2/payments/{id}.
// Répondre 200 ; sinon Mollie relance jusqu'à 10 fois sur ~26 h.
import type { Paiement, Statut } from "./commun.ts";

const API = "https://api.mollie.com/v2";

async function appel(path: string, init: RequestInit = {}) {
  const r = await fetch(API + path, {
    ...init,
    headers: { Authorization: `Bearer ${Deno.env.get("MOLLIE_API_KEY")}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Mollie ${r.status}: ${JSON.stringify(body)}`);
  return body;
}

// Statuts Mollie : open, pending, authorized, paid, canceled, expired, failed.
const normaliser = (s: string): Statut =>
  s === "paid" ? "PAID" : s === "expired" ? "EXPIRED" : s === "failed" || s === "canceled" ? "FAILED" : "PENDING";

export async function creer(o: { ref: string; montant: number; reference: string; retour: string }): Promise<Paiement> {
  const p = await appel("/payments", {
    method: "POST",
    headers: { "Idempotency-Key": o.ref },   // un renvoi réseau ne crée pas deux paiements
    body: JSON.stringify({
      amount: { currency: "EUR", value: o.montant.toFixed(2) },
      description: `Don ${o.reference} – Soirée de solidarité Gaza`,
      redirectUrl: o.retour,
      webhookUrl: `${Deno.env.get("SUPABASE_URL")}/functions/v1/mollie-webhook`,
      metadata: { reference: o.reference, tentative: o.ref },
    }),
  });
  return { id: p.id, url: p._links?.checkout?.href, statut: normaliser(p.status) };
}

export async function lire(id: string): Promise<Statut> {
  const p = await appel(`/payments/${encodeURIComponent(id)}`);
  return normaliser(p.status);
}
