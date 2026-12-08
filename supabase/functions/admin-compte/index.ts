// POST /functions/v1/admin-compte : crée un compte de l'équipe, ou change son mot de passe, depuis la page admin.
// Corps : { email, mot_de_passe, nom, role } pour créer (email = une adresse OU un simple identifiant) ;
// { action: "mot_de_passe", user_id, mot_de_passe } pour changer ; { action: "supprimer", user_id } pour supprimer.
// Fichier autonome (aucun import local) : peut être collé tel quel dans l'éditeur du tableau de bord Supabase.
// Seul un compte de rôle « admin » peut l'appeler : on vérifie le jeton de l'appelant, puis son rôle en base.
// La clé secrète n'existe que côté serveur (variables fournies automatiquement par Supabase).
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_BASE = Deno.env.get("SUPABASE_URL")!;
const CLE_SECRETE = (() => {
  try { const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}"); if (k.default) return k.default as string; } catch { /* ancien format */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
})();
const ROLES = ["benevole", "responsable", "regie", "admin"];
// Compte sans e-mail : l'identifiant devient une adresse interne (aucun e-mail n'y est jamais envoyé).
// Même domaine que dans assets/equipe.js (DOMAINE_IDENTIFIANT).
const DOMAINE_IDENTIFIANT = "equipe.gala-imar.pages.dev";
const cors = {
  "Access-Control-Allow-Origin": "*",   // protégé par le jeton de session + rôle admin
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ erreur: "Méthode non autorisée" }, 405);
  const db = createClient(URL_BASE, CLE_SECRETE, { auth: { persistSession: false } });

  // 1. Qui appelle ? (jeton de session de la personne connectée sur la page admin)
  const jeton = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: moi, error: eMoi } = await db.auth.getUser(jeton);
  if (eMoi || !moi?.user) return json({ erreur: "Connexion requise" }, 401);
  const { data: prof } = await db.from("profils").select("nom, role").eq("user_id", moi.user.id).maybeSingle();
  if (prof?.role !== "admin") return json({ erreur: "Réservé à l'administrateur" }, 403);

  // 2. Contrôles
  let b: { action?: string; user_id?: string; email?: string; mot_de_passe?: string; nom?: string; role?: string };
  try { b = await req.json(); } catch { return json({ erreur: "Requête invalide" }, 400); }

  // Changement de mot de passe d'un compte existant
  if (b.action === "mot_de_passe") {
    const uid = String(b.user_id ?? ""), mdp = String(b.mot_de_passe ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(uid)) return json({ erreur: "Compte invalide" }, 400);
    if (mdp.length < 8) return json({ erreur: "Mot de passe : 8 caractères minimum" }, 400);
    const { data: u, error: eU } = await db.auth.admin.updateUserById(uid, { password: mdp });
    if (eU) return json({ erreur: "Changement impossible : " + eU.message }, 500);
    await db.from("historique").insert({ qui: prof?.nom ?? "admin", action: "mot_de_passe_change", apres: { email: u?.user?.email ?? uid } });
    return json({ ok: true });
  }

  // Suppression d'un membre (son profil part avec, l'historique garde son nom)
  if (b.action === "supprimer") {
    const uid = String(b.user_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(uid)) return json({ erreur: "Compte invalide" }, 400);
    if (uid === moi.user.id) return json({ erreur: "Vous ne pouvez pas supprimer votre propre compte" }, 400);
    const { data: cible } = await db.auth.admin.getUserById(uid);
    const { error: eDel } = await db.auth.admin.deleteUser(uid);
    if (eDel) return json({ erreur: "Suppression impossible : " + eDel.message }, 500);
    await db.from("historique").insert({ qui: prof?.nom ?? "admin", action: "compte_supprime", apres: { email: cible?.user?.email ?? uid } });
    return json({ ok: true });
  }

  const saisi = String(b.email ?? "").trim().toLowerCase();
  if (!saisi.includes("@") && !/^[a-z0-9][a-z0-9._-]{2,29}$/.test(saisi)) return json({ erreur: "Identifiant invalide : 3 à 30 caractères, lettres, chiffres, point, tiret" }, 400);
  const email = saisi.includes("@") ? saisi : `${saisi}@${DOMAINE_IDENTIFIANT}`, nom = String(b.nom ?? "").trim(), role = String(b.role ?? "");
  const mdp = String(b.mot_de_passe ?? "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ erreur: "Adresse e-mail invalide" }, 400);
  if (mdp.length < 8) return json({ erreur: "Mot de passe : 8 caractères minimum" }, 400);
  if (!nom || nom.length > 80) return json({ erreur: "Nom obligatoire" }, 400);
  if (!ROLES.includes(role)) return json({ erreur: "Rôle invalide" }, 400);

  // 3. Création du compte (déjà confirmé) puis du profil
  const { data: cree, error: eCree } = await db.auth.admin.createUser({ email, password: mdp, email_confirm: true });
  if (eCree || !cree?.user) {
    const deja = /already|registered|exists/i.test(eCree?.message ?? "");
    return json({ erreur: deja ? "Un compte existe déjà avec cet e-mail ou cet identifiant" : "Création impossible : " + (eCree?.message ?? "erreur") }, deja ? 409 : 500);
  }
  const { error: eProf } = await db.from("profils").insert({ user_id: cree.user.id, nom, role });
  if (eProf) {
    await db.auth.admin.deleteUser(cree.user.id);   // pas de compte à moitié créé
    return json({ erreur: "Profil impossible : " + eProf.message }, 500);
  }
  await db.from("historique").insert({ qui: prof?.nom ?? "admin", action: "compte_cree", apres: { email, nom, role } });
  return json({ ok: true, user_id: cree.user.id });
});
