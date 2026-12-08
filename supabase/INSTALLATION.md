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
   Elle sert aussi à changer un mot de passe et à supprimer un membre. Après une mise à jour du fichier, recoller le code et redéployer.
   Aucun secret à saisir : Supabase fournit lui-même l'URL et la clé secrète à la fonction.
   (En ligne de commande : `supabase functions deploy admin-compte`.)

Fonctions SQL créées par schema.sql (rien à créer à la main) :
enregistrer_don, rappel_promesse, modifier_don, valider_benevole, valider_final,
annuler_don, afficher_camembert, regler, saisie_manuelle, camembert, mode_demo,
admin_mode_demo, admin_comptes, admin_definir_role, reinitialiser_dons, archives_resume,
paiement_confirme (paiement en ligne, plus tard).

## Plus tard : paiement carte en ligne (Mollie OU SumUp)

Chaque fonction est un fichier **autonome** : Edge Functions › Deploy a new function › Via Editor,
nom exact, coller le fichier, Deploy. Rien d'autre à copier.

| Fonction | Fichier |
|---|---|
| don | supabase/functions/don/index.ts |
| rapprocher | supabase/functions/rapprocher/index.ts |
| mollie-webhook (si Mollie) | supabase/functions/mollie-webhook/index.ts |
| sumup-webhook (si SumUp) | supabase/functions/sumup-webhook/index.ts |

Secrets (Edge Functions › Secrets, à saisir dans Supabase, jamais dans un chat) :

| Nom | Valeur | À quoi ça sert |
|---|---|---|
| PAIEMENT_FOURNISSEUR | `mollie` ou `sumup` | quel prestataire utiliser |
| MOLLIE_API_KEY | `test_…` pour les essais, `live_…` le jour J | créer et relire les paiements Mollie |
| SUMUP_API_KEY, SUMUP_MERCHANT_CODE | si SumUp | idem chez SumUp |
| SITES_AUTORISES | `https://nourben.github.io,https://<projet>.pages.dev` | les sites qui ont le droit d'appeler « don » ; le donateur revient sur celui d'où il vient |

Retour après paiement : sur la page de don du site d'origine, avec `?paiement=REF` ; la page
affiche le merci (payé / en attente / échec) après avoir fait vérifier le paiement par « rapprocher ».
Puis dans `assets/config.js` : `PAIEMENT_EN_LIGNE: true` (fait par Claude le moment venu).

## Vérification JWT (« Verify JWT ») par fonction

| Fonction | Verify JWT | Pourquoi |
|---|---|---|
| admin-compte | **Activée** | appelée avec la session de la personne connectée ; le code vérifie en plus le rôle admin |
| don | Désactivée | appelée par le formulaire public sans connexion ; le code et la base revérifient tout |
| mollie-webhook / sumup-webhook | Désactivée | appelées par Mollie / SumUp ; le paiement est toujours relu chez le prestataire |
| rapprocher | Désactivée | appelée par le donateur au retour (avec la preuve client_id) et par les pages suivi/régie connectées ; le contrôle est fait dans le code |
