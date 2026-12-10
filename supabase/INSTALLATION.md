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
paiement_confirme et passer_au_terminal (paiement en ligne Mollie), admin_affecter, nb_tables.

## Paiement en ligne : Mollie (carte bancaire, Apple Pay, Google Pay, PayPal)

Tout se règle dans la page admin, module « Paiement en ligne » :

- **Interrupteur** (désactivé par défaut) : désactivé, le formulaire ne parle pas de paiement en ligne,
  un bénévole vient avec le terminal. Activé, l'option « Carte bancaire » ouvre à la validation une fenêtre :
  payer en ligne (page Mollie : carte, PayPal, Apple Pay, Google Pay) ou sur le terminal d'un bénévole.
- **Mode Test / Réel** : en Test, la fonction utilise la clé `MOLLIE_API_KEY_TEST` et le donateur voit
  « Mode test actif : paiement fictif » avant la page Mollie. En Réel, elle utilise `MOLLIE_API_KEY_LIVE`.
- Module « **Mode sécurité du gala** » (à activer pour démarrer le gala) : force le mode Réel et coupe le mode démo. Les dons déjà enregistrés ne sont pas touchés.
  Tant qu'il est actif, le mode test, le mode démo et la remise à zéro sont verrouillés.

Un don payé en ligne n'est enregistré qu'une fois le paiement validé par Mollie. Pendant le paiement, il apparaît grisé
dans le suivi (« ⏳ Paiement en ligne en attente », aucune action possible, caché en régie). Si le paiement échoue
ou si Mollie est indisponible, rien n'est enregistré : le donateur peut réessayer, payer sur le terminal d'un bénévole,
choisir un autre moyen de paiement, ou ne pas donner.

Chaque fonction est un fichier **autonome** : Edge Functions › Deploy a new function › Via Editor,
nom exact, coller le fichier, Deploy. Rien d'autre à copier.

| Fonction | Fichier |
|---|---|
| don | supabase/functions/don/index.ts |
| rapprocher | supabase/functions/rapprocher/index.ts |
| mollie-webhook | supabase/functions/mollie-webhook/index.ts |

Secrets (Edge Functions › Secrets, à saisir dans Supabase, jamais dans un chat) :

| Nom | Valeur | À quoi ça sert |
|---|---|---|
| MOLLIE_API_KEY_TEST | la clé `test_…` du profil Mollie | paiements en mode Test (admin) |
| MOLLIE_API_KEY_LIVE | la clé `live_…` du profil Mollie | paiements en mode Réel (admin, forcé par le mode de sécurité du gala) |
| SITES_AUTORISES | `https://nourben.github.io,https://gala-imar.pages.dev` | les sites qui ont le droit d'appeler « don » ; le donateur revient sur celui d'où il vient |

Côté Mollie (tableau de bord, sur ordinateur, profil du site) : activer les moyens de paiement **Cartes**,
**Apple Pay**, **Google Pay** et **PayPal** (PayPal demande de relier le compte PayPal de l'association).
Apple Pay et Google Pay s'affichent sur la page de paiement Mollie quand le téléphone les propose
(iPhone/Safari pour Apple Pay, Android/Chrome pour Google Pay). Aucune vérification de domaine à faire :
le paiement se passe sur la page Mollie, pas sur notre site.

L'ancien secret `MOLLIE_API_KEY` (une seule clé) n'est plus nécessaire : il peut être supprimé une fois les
deux secrets ci-dessus posés (il sert encore de secours s'ils manquent).

Retour après paiement : sur la page de don du site d'origine, avec `?paiement=REF` ; la page fait
vérifier le paiement par « rapprocher » puis affiche le merci, ou propose de réessayer / de payer au terminal.

## Vérification JWT (« Verify JWT ») par fonction

| Fonction | Verify JWT | Pourquoi |
|---|---|---|
| admin-compte | **Activée** | appelée avec la session de la personne connectée ; le code vérifie en plus le rôle admin |
| don | Désactivée | appelée par le formulaire public sans connexion ; le code et la base revérifient tout |
| mollie-webhook | Désactivée | appelée par Mollie ; le paiement est toujours relu chez Mollie |
| rapprocher | Désactivée | appelée par le donateur au retour (avec la preuve client_id) et par les pages suivi/régie connectées ; le contrôle est fait dans le code |
