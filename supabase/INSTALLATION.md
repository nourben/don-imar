# Installer / mettre à jour la base Supabase

## Maintenant (mode manuel : carte sur le terminal d'un bénévole)

1. **SQL Editor › New query** : coller tout `supabase/schema.sql`, **Run**.
   Relançable à volonté, les données sont conservées : c'est aussi la méthode de mise à jour.
2. **Se mettre admin** (une seule fois, remplacer l'e-mail) :
   ```sql
   insert into profils (user_id, nom, role)
   select id, 'Ben', 'admin' from auth.users where email = 'ton-email@exemple.fr'
   on conflict (user_id) do update set role = 'admin';
   ```
3. **Fonction `admin-compte`** (pour créer les comptes depuis la page admin) :
   Edge Functions › Deploy a new function › Via Editor, nom exact `admin-compte`,
   coller `supabase/functions/admin-compte/index.ts`, Deploy.
   Aucun secret à saisir : Supabase fournit lui-même l'URL et la clé secrète à la fonction.
   (En ligne de commande : `supabase functions deploy admin-compte`.)

Fonctions SQL créées par schema.sql (rien à créer à la main) :
enregistrer_don, rappel_promesse, modifier_don, valider_benevole, valider_final,
annuler_don, afficher_camembert, regler, saisie_manuelle, camembert, mode_demo,
admin_mode_demo, admin_comptes, admin_definir_role, reinitialiser_dons, archives_resume,
paiement_confirme (paiement en ligne, plus tard).

## Plus tard : paiement carte en ligne (Mollie OU SumUp)

En ligne de commande (`supabase login`, `supabase link --project-ref xmurdzwuiwexxuztfukg`) :
```
supabase functions deploy don
supabase functions deploy rapprocher
supabase functions deploy mollie-webhook --no-verify-jwt   # si Mollie
supabase functions deploy sumup-webhook --no-verify-jwt    # si SumUp
```
Secrets (Edge Functions › Secrets, à saisir directement dans Supabase, jamais dans un chat) :

| Nom | Valeur |
|---|---|
| PAIEMENT_FOURNISSEUR | `mollie` ou `sumup` |
| MOLLIE_API_KEY | clé Mollie (`test_…` pour les essais, `live_…` le jour J) |
| SUMUP_API_KEY, SUMUP_MERCHANT_CODE | si SumUp |
| SITE_URL | adresse de la page de don |
| SITE_ORIGIN | domaine du site, ex. `https://nourben.github.io` |
| CLE_RAPPROCHEMENT | une phrase longue au hasard (protège la fonction rapprocher) |

Puis dans `assets/config.js` : `PAIEMENT_EN_LIGNE: true`.

## Vérification JWT (« Verify JWT ») par fonction

| Fonction | Verify JWT | Pourquoi |
|---|---|---|
| admin-compte | **Activée** | appelée avec la session de la personne connectée ; le code vérifie en plus le rôle admin |
| don | Désactivée | appelée par le formulaire public sans connexion ; le code et la base revérifient tout |
| mollie-webhook / sumup-webhook | Désactivée | appelées par Mollie / SumUp ; le paiement est toujours relu chez le prestataire |
| rapprocher | Désactivée | appelée par pg_cron ; protégée par l'en-tête secret x-cle-rapprochement (CLE_RAPPROCHEMENT) |
