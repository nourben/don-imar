-- =====================================================================
-- Base des dons — Gala IMAR-ONG
-- À exécuter dans Supabase > SQL Editor. Peut être relancé sans risque sur une base
-- existante (les données sont conservées) : c'est aussi comme ça qu'on applique une mise à jour.
-- Principe : le site public et les pages internes n'écrivent JAMAIS
-- directement dans les tables. Tout passe par des fonctions qui vérifient
-- les droits et gardent un historique.
-- =====================================================================

-- Aucune extension requise : gen_random_uuid() est fournie par PostgreSQL (13+).

-- ---------- Réglages (une seule ligne) ----------
create table if not exists public.reglages (
  id             boolean primary key default true check (id),
  objectif_eur   numeric(12,2) not null default 250000,
  mode_promesses boolean not null default false,   -- la régie affiche les promesses sur le camembert
  nb_tables      int not null default 15,
  mode_demo      boolean not null default false,  -- admin : pages en démonstration (données fictives, choix du rôle)
  dernier_rapprochement timestamptz,             -- dernière vérification globale des paiements en attente
  son_ecran      boolean not null default true    -- régie : son du grand écran activé
);
insert into public.reglages default values on conflict do nothing;

-- ---------- Profils des bénévoles ----------
-- Un compte Supabase Auth par personne ; son rôle est donné ici par un administrateur.
-- admin : réservé à Ben, a tous les droits + la remise à zéro (page admin).
create table if not exists public.profils (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nom     text not null,
  role    text not null check (role in ('benevole','responsable','regie','admin'))
);
-- Affectation des tables : un bénévole (compte) par table, un bénévole peut avoir plusieurs tables.
create table if not exists public.affectations (
  table_num int primary key check (table_num between 1 and 200),
  user_id   uuid not null references auth.users(id) on delete cascade,
  le        timestamptz not null default now()
);

-- ---------- Dons et promesses ----------
create table if not exists public.dons (
  id             bigint generated always as identity primary key,
  client_id      uuid unique,                  -- généré par le téléphone : un renvoi ne crée jamais de doublon
  reference      text not null unique,         -- DON-XXXXXX / PRO-XXXXXX, affichée au donateur
  cree_le        timestamptz not null default now(),
  nature         text not null default 'don' check (nature in ('don','promesse')),
  canal          text not null default 'site' check (canal in ('site','manuel')),
  type_donateur  text check (type_donateur in ('perso','pro','asso')),
  montant_eur    numeric(12,2) not null check (montant_eur > 0 and montant_eur <= 10000000),
  moyen          text check (moyen in ('carte','cheque','especes','virement','paypal')),  -- paypal : en ligne via Mollie
  paiement_en_ligne boolean not null default false,
  table_num      int check (table_num between 1 and 999),
  numero_formulaire text,                      -- n° du formulaire papier (saisie manuelle)
  date_promesse  date,                         -- promesse : date prévue du virement
  rappel_mail    boolean not null default false,
  newsletter     boolean not null default false,  -- consentement explicite (case non pré-cochée)
  newsletter_le  timestamptz,                     -- date du consentement (preuve RGPD)
  raison_sociale text, siret text,
  prenom text, nom text, telephone text, email text,
  recu_fiscal    boolean not null default false,
  adresse text, code_postal text, ville text,
  commentaire    text,
  -- Cycle de vie : enregistre (donateur) -> valide_benevole (bénévole) -> valide_final (responsable)
  --                -> affiche (régie : visible sur le camembert). annule possible jusqu'à valide_final.
  -- Saisie manuelle de la régie : statut à part « saisie_regie », sans validation
  -- (le rapprochement avec les justificatifs est fait à la main par l'équipe après le gala).
  statut         text not null default 'enregistre'
                 check (statut in ('enregistre','valide_benevole','valide_final','saisie_regie','affiche','annule','attente_paiement','paiement_echoue')),
  benevole_le    timestamptz,
  benevole_par   text,
  valide_le      timestamptz,                  -- validation finale
  valide_par     text,                         -- nom du responsable, ou « Paiement en ligne »
  affiche_le     timestamptz,
  modifie_le     timestamptz,
  annule_le      timestamptz,                  -- suppression (le don reste visible dans « Supprimés »)
  annule_par     text,
  motif_annulation text
);
create index if not exists dons_suivi on public.dons (table_num, cree_le) where statut in ('enregistre','valide_benevole');
create index if not exists dons_valides on public.dons (montant_eur desc) where statut in ('valide_final','saisie_regie','affiche');

-- ---------- Tentatives de paiement en ligne (Mollie : carte bancaire ou PayPal) ----------
create table if not exists public.paiements (
  id           bigint generated always as identity primary key,
  don_id       bigint not null references public.dons(id),
  cree_le      timestamptz not null default now(),
  fournisseur  text not null default 'mollie',
  checkout_id  text not null unique,                -- id du paiement Mollie (tr_…)
  checkout_ref text not null unique,
  url          text,
  statut       text not null default 'PENDING'   -- statut commun : PENDING, PAID, FAILED, EXPIRED (relu chez le prestataire)
);

-- ---------- Mises à jour d'une base créée avec une version précédente de ce fichier ----------
-- Paiement en ligne : le don n'est vraiment enregistré qu'une fois payé (ou passé au terminal).
--   attente_paiement : paiement Mollie en cours (visible grisé dans le suivi, rien d'autre possible)
--   paiement_echoue  : paiement refusé, annulé, expiré ou Mollie indisponible = don non enregistré (caché partout)
alter table public.dons drop constraint if exists dons_statut_check;
alter table public.dons add constraint dons_statut_check
  check (statut in ('enregistre','valide_benevole','valide_final','saisie_regie','affiche','annule','attente_paiement','paiement_echoue'));
alter table public.reglages add column if not exists mode_demo boolean not null default false;
alter table public.reglages add column if not exists dernier_rapprochement timestamptz;
alter table public.reglages add column if not exists son_ecran boolean not null default true;
-- Nom facultatif des tables (ex. {"3": "Les Oliviers"}) : le numéro reste toujours affiché, le nom s'ajoute à côté.
alter table public.reglages add column if not exists noms_tables jsonb not null default '{}'::jsonb;
-- Objectif 2026 ramené à 250 000 € (réglable ensuite depuis l'admin) : on ne touche qu'à l'ancienne valeur par défaut.
alter table public.reglages alter column objectif_eur set default 250000;
update public.reglages set objectif_eur = 250000 where id and objectif_eur = 700000;
alter table public.reglages add column if not exists restriction_tables boolean not null default false;  -- bénévole : ne voit que ses tables
alter table public.reglages add column if not exists seuil_alerte_cb numeric(12,2) not null default 1000;  -- alerte rouge aux responsables (carte en ligne)
alter table public.dons add column if not exists newsletter boolean not null default false;
alter table public.dons add column if not exists newsletter_le timestamptz;
alter table public.dons add column if not exists annule_le timestamptz;
alter table public.dons add column if not exists annule_par text;
alter table public.dons add column if not exists motif_annulation text;
alter table public.profils drop constraint if exists profils_role_check;
alter table public.profils add constraint profils_role_check check (role in ('benevole','responsable','regie','admin'));
alter table public.paiements add column if not exists fournisseur text not null default 'mollie';
alter table public.paiements alter column fournisseur set default 'mollie';
alter table public.paiements drop constraint if exists paiements_fournisseur_check;
-- Mode Mollie du paiement (test ou live) : on le relit plus tard avec la clé du même mode.
alter table public.paiements add column if not exists mode text not null default 'test';
-- Paiement en ligne piloté depuis l'admin : désactivé par défaut ; mode test (faux paiements) ou live (réel).
alter table public.reglages add column if not exists paiement_en_ligne boolean not null default false;
alter table public.reglages add column if not exists paiement_mode text not null default 'test';
alter table public.reglages drop constraint if exists reglages_paiement_mode_check;
alter table public.reglages add constraint reglages_paiement_mode_check check (paiement_mode in ('test','live'));
-- Test live privé (module visible du seul compte propriétaire) : jusqu'à cette heure, le paiement en ligne
-- passe en clé LIVE pour ce compte uniquement, et il est coupé pour tous les autres donateurs.
alter table public.reglages add column if not exists paiement_prive_jusqua timestamptz;
-- Mode gala : le gala a réellement démarré (paiement réel forcé, démo et remise à zéro verrouillées).
alter table public.reglages add column if not exists gala_demarre boolean not null default false;
alter table public.reglages add column if not exists gala_demarre_le timestamptz;
-- Grand écran : animation avec paillettes (interrupteur dans la régie).
alter table public.reglages add column if not exists paillettes boolean not null default true;
-- Projets que le donateur peut choisir de soutenir (facultatif), liste réglée dans l'admin.
alter table public.reglages add column if not exists projets jsonb not null default '["Eau","Tente","Transport","Éducation","Nourriture"]'::jsonb;
alter table public.dons add column if not exists projet text;   -- projet choisi par le donateur (facultatif)
alter table public.dons add column if not exists micro text;    -- invocation demandée / message à lire au micro (facultatif)
alter table public.dons drop constraint if exists dons_moyen_check;
alter table public.dons add constraint dons_moyen_check check (moyen in ('carte','cheque','especes','virement','paypal'));
drop function if exists public.rapprocher_saisie(bigint,bigint,text);
drop function if exists public.annuler_rapprochement(bigint);
drop index if exists public.dons_a_rapprocher;
alter table public.dons drop column if exists rapproche_don, drop column if exists rapproche_le,
  drop column if exists rapproche_par, drop column if exists rapproche_note;

create index if not exists paiements_en_attente on public.paiements (cree_le) where statut = 'PENDING';

-- ---------- Historique de chaque action ----------
create table if not exists public.historique (
  id      bigint generated always as identity primary key,
  le      timestamptz not null default now(),
  don_id  bigint references public.dons(id),
  qui     text not null,
  action  text not null,
  avant   jsonb,
  apres   jsonb
);
-- Dons supprimés avant l'ajout de ces colonnes : on reprend qui / quand / pourquoi dans l'historique.
update public.dons d set annule_le = h.le, annule_par = h.qui, motif_annulation = h.apres->>'motif'
  from (select distinct on (don_id) don_id, le, qui, apres from public.historique where action in ('annulation','suppression') order by don_id, le desc) h
 where d.id = h.don_id and d.statut = 'annule' and d.annule_le is null;

-- ---------- File des e-mails de confirmation ----------
create table if not exists public.emails (
  id        bigint generated always as identity primary key,
  cree_le   timestamptz not null default now(),
  don_id    bigint not null references public.dons(id),
  modele    text not null,                 -- 'paiement_recu', 'promesse_enregistree', 'promesse_rappel'
  envoyer_apres timestamptz not null default now(),
  envoye_le timestamptz,
  essais    int not null default 0,
  erreur    text,
  unique (don_id, modele)
);

-- ---------- Sécurité : aucune écriture directe ----------
alter table public.reglages   enable row level security;
alter table public.profils    enable row level security;
alter table public.dons       enable row level security;
alter table public.paiements  enable row level security;
alter table public.historique enable row level security;
alter table public.emails     enable row level security;
alter table public.affectations enable row level security;
revoke all on public.reglages, public.profils, public.dons, public.paiements, public.historique, public.emails
  from anon, authenticated;

create or replace function public.mon_role() returns text
language sql stable security definer set search_path = public as
$$ select role from profils where user_id = auth.uid() $$;

create or replace function public.mon_nom() returns text
language sql stable security definer set search_path = public as
$$ select nom from profils where user_id = auth.uid() $$;

-- Lecture pour les bénévoles connectés (tous rôles).
grant select on public.dons, public.paiements, public.reglages, public.historique to authenticated;
grant select on public.profils to authenticated;
grant select on public.affectations to authenticated;
drop policy if exists lire_affectations on public.affectations;
create policy lire_affectations on public.affectations for select to authenticated using (mon_role() is not null);
drop policy if exists lire_dons on public.dons;
create policy lire_dons      on public.dons       for select to authenticated using (mon_role() is not null);
drop policy if exists lire_paiements on public.paiements;
create policy lire_paiements on public.paiements  for select to authenticated using (mon_role() is not null);
drop policy if exists lire_reglages on public.reglages;
create policy lire_reglages  on public.reglages   for select to authenticated using (mon_role() is not null);
drop policy if exists lire_histo on public.historique;
create policy lire_histo     on public.historique for select to authenticated using (mon_role() is not null);
drop policy if exists lire_profil on public.profils;
create policy lire_profil    on public.profils    for select to authenticated using (user_id = auth.uid() or mon_role() in ('regie','admin'));

-- Mises à jour en direct sur les pages internes.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'dons') then
      alter publication supabase_realtime add table public.dons;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'reglages') then
      alter publication supabase_realtime add table public.reglages;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'affectations') then
      alter publication supabase_realtime add table public.affectations;
    end if;
  end if;
end $$;

-- ---------- Outils internes ----------
create or replace function public._exiger(roles text[]) returns text
language plpgsql stable security definer set search_path = public as $$
declare r text := mon_role();
begin
  if r is null or not (r = 'admin' or r = any(roles)) then   -- l'admin passe partout
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  return coalesce(mon_nom(), r);
end $$;

-- Référence lisible (DON-3F9A2C) tirée au hasard, en évitant une référence déjà prise.
-- Sans pgcrypto (sur Supabase elle est dans le schéma « extensions », hors du chemin des fonctions).
create or replace function public._nouvelle_ref(prefixe text) returns text
language plpgsql volatile set search_path = public as $$
declare r text;
begin
  loop
    r := prefixe || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    exit when not exists (select 1 from dons where reference = r);
  end loop;
  return r;
end $$;

-- =====================================================================
-- 1. Site public
-- Mode manuel (pour l'instant) : le formulaire appelle enregistrer_don directement
-- avec la clé publique (anon). Tout est donc revérifié ici. La carte se paie sur
-- le terminal d'un bénévole : depuis le site public, en_ligne est toujours faux.
-- Paiement en ligne (carte ou PayPal) : la fonction serveur « don » (clé service) enregistre le don puis crée le paiement Mollie.
-- =====================================================================
create or replace function public._txt(d jsonb, k text, maxi int default 120) returns text
language plpgsql immutable as $$
declare v text := nullif(btrim(d->>k), '');
begin
  if length(v) > maxi then raise exception 'Champ % trop long', k using errcode = '22023'; end if;
  return v;
end $$;

-- Projet : seulement un nom présent dans la liste réglée dans l'admin (sinon aucun projet).
create or replace function public._projet(v text) returns text
language sql stable security definer set search_path = public as $$
  select p from reglages r, jsonb_array_elements_text(r.projets) as p where p = btrim(coalesce(v,'')) limit 1 $$;
revoke all on function public._projet(text) from public, anon;

create or replace function public.enregistrer_don(d jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  ref text; v_id bigint;
  v_nature text := coalesce(d->>'nature','don');
  v_moyen  text := d->>'moyen';
  v_type   text := coalesce(d->>'type','perso');
  v_montant numeric; v_table int; v_date date; v_cid uuid;
  v_service boolean := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '') = 'service_role';
  v_en_ligne boolean; v_ex text;
begin
  -- ---- Contrôles (le navigateur n'est jamais cru sur parole) ----
  begin
    v_cid := (d->>'client_id')::uuid;
    v_montant := (d->>'montant')::numeric;
    v_table := nullif(d->>'table','')::int;
    v_date := nullif(d->>'date_promesse','')::date;
  exception when others then raise exception 'Données invalides' using errcode = '22023'; end;
  if v_cid is null then raise exception 'client_id manquant' using errcode = '22023'; end if;
  if v_nature not in ('don','promesse') then raise exception 'Nature invalide' using errcode = '22023'; end if;
  if v_type not in ('perso','pro','asso') then raise exception 'Type de donateur invalide' using errcode = '22023'; end if;
  if v_montant is null or v_montant < 1 or v_montant > 1000000 then raise exception 'Montant invalide' using errcode = '22023'; end if;
  if v_table is null or v_table < 1 or v_table > (select nb_tables from reglages) then raise exception 'Numéro de table invalide' using errcode = '22023'; end if;
  if v_nature = 'promesse' then
    -- promesses : carte (plus tard, sur le site ou dans les locaux de l'asso), chèque, espèces ou virement ; jamais en ligne ici.
    v_moyen := coalesce(v_moyen, 'virement');   -- anciennes pages encore ouvertes : virement par défaut
    if v_moyen not in ('carte','cheque','especes','virement') then raise exception 'Moyen de paiement invalide' using errcode = '22023'; end if;
    if v_date is null or v_date < current_date - 1 or v_date > current_date + 400 then
      raise exception 'Date de virement invalide' using errcode = '22023';
    end if;
  else
    v_date := null;
    if v_moyen is null or v_moyen not in ('carte','cheque','especes','virement','paypal') then raise exception 'Moyen de paiement invalide' using errcode = '22023'; end if;
  end if;
  if _txt(d,'prenom') is null or _txt(d,'nom') is null or _txt(d,'telephone',30) is null then
    raise exception 'Coordonnées incomplètes' using errcode = '22023';
  end if;
  if _txt(d,'email',200) is null or _txt(d,'email',200) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$' then
    raise exception 'Adresse e-mail invalide' using errcode = '22023';
  end if;
  if v_type <> 'perso' and _txt(d,'raison_sociale',200) is null then raise exception 'Raison sociale manquante' using errcode = '22023'; end if;
  perform _txt(d,'siret',20), _txt(d,'adresse',200), _txt(d,'code_postal',10), _txt(d,'ville');
  v_en_ligne := v_service and v_nature = 'don' and v_moyen in ('carte','paypal') and coalesce((d->>'en_ligne')::boolean,false);
  if v_moyen = 'paypal' and not v_en_ligne then raise exception 'PayPal se paie uniquement en ligne' using errcode = '22023'; end if;

  -- Même don repris après un paiement en ligne en attente ou échoué (réessai, terminal, autre moyen) : on met à jour la ligne.
  select id, statut, reference into v_id, v_ex, ref from dons where client_id = v_cid for update;
  if v_id is not null then
    if v_ex not in ('attente_paiement','paiement_echoue') then return ref; end if;   -- renvoi du même don déjà enregistré
    update dons set type_donateur = v_type, montant_eur = v_montant, moyen = v_moyen, paiement_en_ligne = v_en_ligne, table_num = v_table,
           raison_sociale = case when v_type <> 'perso' then _txt(d,'raison_sociale',200) end, siret = case when v_type <> 'perso' then _txt(d,'siret',20) end,
           prenom = _txt(d,'prenom'), nom = _txt(d,'nom'), telephone = _txt(d,'telephone',30), email = lower(_txt(d,'email',200)),
           recu_fiscal = coalesce((d->>'recu')::boolean,false), adresse = _txt(d,'adresse',200), code_postal = _txt(d,'code_postal',10), ville = _txt(d,'ville'),
           newsletter = coalesce((d->>'newsletter')::boolean,false), newsletter_le = case when coalesce((d->>'newsletter')::boolean,false) then coalesce(newsletter_le, now()) end,
           projet = _projet(d->>'projet'), micro = _txt(d,'micro',500),
           statut = case when v_en_ligne then 'attente_paiement' else 'enregistre' end, cree_le = case when v_en_ligne then cree_le else now() end, modifie_le = now()
     where id = v_id;
    insert into historique (don_id, qui, action, apres) values (v_id, 'site', case when v_en_ligne then 'nouvel_essai_paiement' else 'enregistrement_apres_paiement' end, d - 'client_id');
    if not v_en_ligne then insert into emails (don_id, modele) values (v_id, 'don_enregistre') on conflict do nothing; end if;
    return ref;
  end if;

  insert into dons (client_id, reference, nature, canal, type_donateur, montant_eur, moyen, statut,
                    paiement_en_ligne, table_num, date_promesse, rappel_mail,
                    raison_sociale, siret, prenom, nom, telephone, email,
                    recu_fiscal, adresse, code_postal, ville, newsletter, newsletter_le, projet, micro)
  values (v_cid,
          _nouvelle_ref(case when v_nature = 'promesse' then 'PRO' else 'DON' end),
          v_nature, 'site', v_type, v_montant, v_moyen, case when v_en_ligne then 'attente_paiement' else 'enregistre' end, v_en_ligne,
          v_table, v_date,
          v_nature = 'promesse' and coalesce((d->>'rappel_mail')::boolean,false),
          case when v_type <> 'perso' then _txt(d,'raison_sociale',200) end, case when v_type <> 'perso' then _txt(d,'siret',20) end,
          _txt(d,'prenom'), _txt(d,'nom'), _txt(d,'telephone',30), lower(_txt(d,'email',200)),
          coalesce((d->>'recu')::boolean,false),
          _txt(d,'adresse',200), _txt(d,'code_postal',10), _txt(d,'ville'),
          coalesce((d->>'newsletter')::boolean,false), case when coalesce((d->>'newsletter')::boolean,false) then now() end,
          _projet(d->>'projet'), _txt(d,'micro',500))
  on conflict (client_id) do nothing
  returning id, reference into v_id, ref;

  if v_id is null then  -- renvoi du même don (réseau coupé, double clic) : on rend la même référence
    select reference into ref from dons where client_id = v_cid;
    return ref;
  end if;

  insert into historique (don_id, qui, action, apres) values (v_id, 'site', 'creation', d - 'client_id');

  -- Confirmation immédiate sauf carte en ligne (envoyée après confirmation du prestataire).
  if not v_en_ligne then
    insert into emails (don_id, modele) values (v_id, case when v_nature = 'promesse' then 'promesse_enregistree' else 'don_enregistre' end);
  end if;
  if v_nature = 'promesse' and coalesce((d->>'rappel_mail')::boolean,false) then
    insert into emails (don_id, modele, envoyer_apres)
    values (v_id, 'promesse_rappel', (v_date - 1)::timestamptz + interval '9 hours');
  end if;
  return ref;
end $$;

-- Promesse : le donateur active / coupe le rappel par e-mail la veille (bouton après l'envoi).
-- Identifiée par le client_id, connu seulement du téléphone qui a fait la promesse.
create or replace function public.rappel_promesse(p_client_id uuid, p_oui boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_date date;
begin
  update dons set rappel_mail = p_oui where client_id = p_client_id and nature = 'promesse' and statut <> 'annule'
  returning id, date_promesse into v_id, v_date;
  if v_id is null then raise exception 'Promesse introuvable' using errcode = '22023'; end if;
  if p_oui then
    insert into emails (don_id, modele, envoyer_apres)
    values (v_id, 'promesse_rappel', (v_date - 1)::timestamptz + interval '9 hours') on conflict do nothing;
  else
    delete from emails where don_id = v_id and modele = 'promesse_rappel' and envoye_le is null;
  end if;
end $$;

-- Paiement en ligne confirmé par Mollie (appelée par les fonctions serveur).
create or replace function public.paiement_confirme(p_checkout_id text, p_statut text) returns void
language plpgsql security definer set search_path = public as $$
declare v_don bigint;
begin
  update paiements set statut = p_statut where checkout_id = p_checkout_id returning don_id into v_don;
  if v_don is null then return; end if;
  if p_statut in ('FAILED','EXPIRED') then
    -- Plus aucun paiement en cours ni payé pour ce don : il n'est pas enregistré (caché partout).
    update dons set statut = 'paiement_echoue', modifie_le = now()
     where id = v_don and statut = 'attente_paiement'
       and not exists (select 1 from paiements p where p.don_id = v_don and p.statut in ('PENDING','PAID'));
    if found then insert into historique (don_id, qui, action, apres) values (v_don, 'paiement en ligne', 'paiement_echoue', jsonb_build_object('checkout_id', p_checkout_id, 'statut', p_statut)); end if;
    return;
  end if;
  if p_statut <> 'PAID' then return; end if;
  update dons set statut = 'valide_final', valide_le = now(), valide_par = 'Paiement en ligne', paiement_en_ligne = true
   where id = v_don and statut in ('attente_paiement','paiement_echoue','enregistre','valide_benevole');
  if found then
    insert into historique (don_id, qui, action, apres) values (v_don, 'paiement en ligne', 'validation', jsonb_build_object('checkout_id', p_checkout_id));
    insert into emails (don_id, modele) values (v_don, 'paiement_recu') on conflict do nothing;
  end if;
end $$;

-- Paiement en ligne échoué (refusé, annulé, expiré chez Mollie, ou Mollie indisponible) : le don n'est pas effacé,
-- il apparaît dans « Supprimés » (suivi) avec un motif clair (Ben 12/12). S'il est retenté ou passé au terminal, il en ressort.
create or replace function public._motif_echec() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if new.statut = 'paiement_echoue' and (tg_op = 'INSERT' or old.statut is distinct from 'paiement_echoue') then
    select p.statut into v from paiements p where p.don_id = new.id order by p.cree_le desc limit 1;
    new.annule_le := now(); new.annule_par := 'Paiement en ligne (Mollie)';
    new.motif_annulation := case
      when v is null then 'Échec du paiement en ligne Mollie : service de paiement indisponible au moment du don. Aucun débit, don non enregistré.'
      when v = 'EXPIRED' then 'Échec du paiement en ligne Mollie : paiement non terminé à temps, expiré chez Mollie. Aucun débit, don non enregistré.'
      else 'Échec du paiement en ligne Mollie : paiement refusé par la banque ou abandonné par le donateur. Aucun débit, don non enregistré.' end;
  elsif tg_op = 'UPDATE' and old.statut = 'paiement_echoue' and new.statut not in ('paiement_echoue','annule') then
    new.annule_le := null; new.annule_par := null; new.motif_annulation := null;   -- nouvel essai, terminal ou finalement payé
  end if;
  return new;
end $$;
revoke all on function public._motif_echec() from public, anon, authenticated;
drop trigger if exists dons_motif_echec on public.dons;
create trigger dons_motif_echec before insert or update of statut on public.dons for each row execute function public._motif_echec();
-- Échecs déjà présents (avant cette version) : même motif.
update public.dons d set annule_le = coalesce(d.modifie_le, d.cree_le), annule_par = 'Paiement en ligne (Mollie)',
  motif_annulation = 'Échec du paiement en ligne Mollie (paiement refusé, abandonné, expiré ou Mollie indisponible). Aucun débit, don non enregistré.'
 where d.statut = 'paiement_echoue' and d.motif_annulation is null;

-- Le donateur abandonne le paiement en ligne : son don passe au terminal d'un bénévole (preuve : client_id, connu de son seul téléphone).
create or replace function public.passer_au_terminal(p_client_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  update dons set paiement_en_ligne = false, moyen = 'carte', statut = 'enregistre', cree_le = now(), modifie_le = now()
   where client_id = p_client_id and (statut in ('attente_paiement','paiement_echoue') or (statut = 'enregistre' and paiement_en_ligne))
  returning id into v_id;
  if v_id is not null then
    insert into historique (don_id, qui, action) values (v_id, 'donateur', 'passage_au_terminal');
    insert into emails (don_id, modele) values (v_id, 'don_enregistre') on conflict do nothing;
  end if;
end $$;
revoke all on function public.passer_au_terminal(uuid) from public;
grant execute on function public.passer_au_terminal(uuid) to anon, authenticated;

revoke all on function public.enregistrer_don(jsonb), public.rappel_promesse(uuid,boolean), public.paiement_confirme(text,text), public._txt(jsonb,text,int)
  from public, anon, authenticated;
grant execute on function public.enregistrer_don(jsonb), public.rappel_promesse(uuid,boolean) to anon, authenticated;

-- =====================================================================
-- 2. Pages internes (appelées par les bénévoles connectés)
-- =====================================================================
-- Modifier les infos d'une demande (tous rôles), tant qu'elle n'est pas validée en final.
create or replace function public.modifier_don(p_id bigint, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare qui text := _exiger(array['benevole','responsable','regie']); avant jsonb;
begin
  select to_jsonb(d) into avant from dons d where id = p_id for update;
  if avant is null then raise exception 'Don introuvable'; end if;
  if avant->>'statut' not in ('enregistre','valide_benevole') then raise exception 'Don déjà validé en final : modification impossible'; end if;
  update dons set
    montant_eur   = coalesce(nullif(p->>'montant','')::numeric, montant_eur),
    moyen         = coalesce(nullif(p->>'moyen',''), moyen),
    table_num     = case when p ? 'table' then nullif(p->>'table','')::int else table_num end,
    numero_formulaire = case when p ? 'numero_formulaire' then _txt(p,'numero_formulaire', 40) else numero_formulaire end,
    prenom    = case when p ? 'prenom'    then _txt(p,'prenom')    else prenom end,
    nom       = case when p ? 'nom'       then _txt(p,'nom')       else nom end,
    telephone = case when p ? 'telephone' then _txt(p,'telephone', 30) else telephone end,
    email     = case when p ? 'email'     then _txt(p,'email', 200)     else email end,
    raison_sociale = case when p ? 'raison_sociale' then _txt(p,'raison_sociale', 200) else raison_sociale end,
    adresse   = case when p ? 'adresse'   then _txt(p,'adresse', 200)   else adresse end,
    code_postal = case when p ? 'code_postal' then _txt(p,'code_postal', 10) else code_postal end,
    ville     = case when p ? 'ville'     then _txt(p,'ville')     else ville end,
    recu_fiscal = coalesce((p->>'recu')::boolean, recu_fiscal),
    commentaire = case when p ? 'commentaire' then _txt(p,'commentaire', 500) else commentaire end,
    projet    = case when p ? 'projet' then _projet(p->>'projet') else projet end,
    micro     = case when p ? 'micro'  then _txt(p,'micro', 500) else micro end,
    modifie_le = now()
  where id = p_id;
  insert into historique (don_id, qui, action, avant, apres) values (p_id, qui, 'modification', avant, p);
end $$;

-- Étape 2 : le bénévole a traité la demande (un responsable peut aussi le faire).
create or replace function public.valider_benevole(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare qui text := _exiger(array['benevole','responsable','regie']);
begin
  update dons set statut = 'valide_benevole', benevole_le = now(), benevole_par = qui
   where id = p_id and statut = 'enregistre';
  if not found then raise exception 'Don déjà traité ou introuvable'; end if;
  insert into historique (don_id, qui, action) values (p_id, qui, 'validation_benevole');
end $$;

-- Étape 3 : validation finale par un responsable (après le bénévole).
create or replace function public.valider_final(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare qui text := _exiger(array['responsable','regie']);
begin
  update dons set statut = 'valide_final', valide_le = now(), valide_par = qui
   where id = p_id and statut = 'valide_benevole';
  if not found then raise exception 'Le don doit d''abord être validé par un bénévole'; end if;
  insert into historique (don_id, qui, action) values (p_id, qui, 'validation_finale');
end $$;

-- Supprimer un don (statut « annule ») : responsable ou régie. Motif obligatoire ; qui, quand et pourquoi restent sur le don.
create or replace function public.annuler_don(p_id bigint, p_motif text) returns void
language plpgsql security definer set search_path = public as $$
declare qui text := _exiger(array['responsable','regie']); v_motif text := left(btrim(coalesce(p_motif,'')), 300);
begin
  if v_motif = '' then raise exception 'Indiquez le motif de la suppression' using errcode = '22023'; end if;
  -- Tout don visible (à traiter, validé, saisi ou affiché sur le grand écran) peut être supprimé : il quitte le grand écran.
  update dons set statut = 'annule', modifie_le = now(), annule_le = now(), annule_par = qui, motif_annulation = v_motif, affiche_le = null
   where id = p_id and statut in ('enregistre','valide_benevole','valide_final','saisie_regie','affiche');
  if not found then raise exception 'Don introuvable ou déjà supprimé'; end if;
  insert into historique (don_id, qui, action, apres) values (p_id, qui, 'suppression', jsonb_build_object('motif', v_motif));
end $$;

-- Étape 4 : la régie affiche un don validé sur le camembert (ou le retire : retour à valide_final).
create or replace function public.afficher_camembert(p_id bigint, p_oui boolean) returns void
language plpgsql security definer set search_path = public as $$
declare qui text := _exiger(array['regie','responsable']);
begin
  if p_oui then
    update dons set statut = 'affiche', affiche_le = now()
     where id = p_id and statut in ('valide_final','saisie_regie');   -- dons et promesses (promesses : cochées une par une, Ben 11/12)
  else   -- retour à l'état précédent : saisie régie pour une saisie manuelle, sinon validé final
    update dons set statut = case when canal = 'manuel' then 'saisie_regie' else 'valide_final' end, affiche_le = null
     where id = p_id and statut = 'affiche';
  end if;
  if not found then
    -- déjà dans l'état demandé (double appui, autre écran de régie, « Tout afficher » relancé) : rien à faire, pas d'erreur
    if exists (select 1 from dons where id = p_id and (statut = 'affiche') = p_oui and statut not in ('annule','paiement_echoue','attente_paiement')
               and (p_oui or statut in ('valide_final','saisie_regie'))) then return; end if;
    raise exception 'Seuls les dons et promesses validés en final ou saisis par la régie peuvent être affichés';
  end if;
  insert into historique (don_id, qui, action, apres) values (p_id, qui, 'camembert', jsonb_build_object('affiche', p_oui));
end $$;

-- Régie : mode promesses et réglages.
create or replace function public.regler(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare qui text := _exiger(array['regie','responsable']);
begin
  update reglages set
    mode_promesses = coalesce((p->>'mode_promesses')::boolean, mode_promesses),
    objectif_eur   = case when (p->>'objectif_eur')::numeric between 1 and 100000000 then (p->>'objectif_eur')::numeric else objectif_eur end,
    nb_tables      = case when (p->>'nb_tables')::int between 1 and 200 then (p->>'nb_tables')::int else nb_tables end,
    restriction_tables = coalesce((p->>'restriction_tables')::boolean, restriction_tables),
    son_ecran      = coalesce((p->>'son_ecran')::boolean, son_ecran),
    paillettes     = coalesce((p->>'paillettes')::boolean, paillettes),
    seuil_alerte_cb = greatest(0, coalesce((p->>'seuil_alerte_cb')::numeric, seuil_alerte_cb)),
    -- Projets : 30 au plus, 40 caractères chacun, vides et doublons retirés, ordre gardé.
    projets        = case when jsonb_typeof(p->'projets') = 'array' then
                       (select coalesce(jsonb_agg(v order by o), '[]'::jsonb) from (
                          select distinct on (lower(left(btrim(v), 40))) left(btrim(v), 40) as v, o
                            from jsonb_array_elements_text(p->'projets') with ordinality as e(v, o) where btrim(v) <> ''
                           order by lower(left(btrim(v), 40)), o) x where o <= 30)
                     else projets end,
    -- Noms des tables : numéros 1 à 999, noms de 40 caractères au plus, noms vides retirés.
    noms_tables    = case when jsonb_typeof(p->'noms_tables') = 'object' then
                       (select coalesce(jsonb_object_agg(k, left(btrim(v), 40)), '{}'::jsonb)
                          from jsonb_each_text(p->'noms_tables') as e(k, v) where k ~ '^[1-9][0-9]{0,2}$' and btrim(v) <> '')
                     else noms_tables end
   where id;  -- WHERE obligatoire : Supabase refuse les UPDATE/DELETE sans WHERE (pg_safeupdate)
  -- Moins de tables : les affectations des tables disparues sont retirées (l'admin a confirmé avant).
  if p ? 'nb_tables' then delete from affectations where table_num > (select nb_tables from reglages); end if;
  insert into historique (qui, action, apres) values (qui, 'reglages', p);
end $$;

-- Régie : saisie manuelle en mode dégradé (seul le montant est obligatoire).
-- Pas de validation : statut « saisie_regie » ; rapprochement manuel par l'équipe après le gala.
create or replace function public.saisie_manuelle(p jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare qui text := _exiger(array['regie','responsable']); ref text; v_id bigint;
begin
  if nullif(p->>'montant','') is null then raise exception 'Montant obligatoire'; end if;
  if coalesce(nullif(p->>'nature',''),'don') not in ('don','promesse') then raise exception 'Type invalide' using errcode = '22023'; end if;
  insert into dons (reference, nature, canal, montant_eur, moyen, table_num, numero_formulaire,
                    prenom, nom, email, telephone, adresse, commentaire, cree_le,
                    statut, valide_le, valide_par, date_promesse, projet, micro)
  values (_nouvelle_ref(case when p->>'nature' = 'promesse' then 'PRO' else 'MAN' end),
          coalesce(nullif(p->>'nature',''),'don'), 'manuel', (p->>'montant')::numeric, nullif(p->>'moyen',''),
          nullif(p->>'table','')::int, _txt(p,'numero_formulaire', 40),
          _txt(p,'prenom'), _txt(p,'nom'), _txt(p,'email', 200), _txt(p,'telephone', 30),
          _txt(p,'adresse', 200), _txt(p,'commentaire', 500),
          coalesce(nullif(p->>'le','')::timestamptz, now()),
          'saisie_regie', null, null,
          case when p->>'nature' = 'promesse' then nullif(p->>'date_promesse','')::date end,
          _projet(p->>'projet'), _txt(p,'micro', 500))
  returning id, reference into v_id, ref;
  insert into historique (don_id, qui, action, apres) values (v_id, qui, 'saisie_manuelle', p);
  return ref;
end $$;

-- Régie : corriger une saisie manuelle (erreur de frappe…), même déjà affichée sur le grand écran.
create or replace function public.modifier_saisie_regie(p_id bigint, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare qui text := _exiger(array['regie','responsable']); avant jsonb; v_montant numeric; v_table int; v_le timestamptz; v_nature text;
begin
  select to_jsonb(d) into avant from dons d where id = p_id for update;
  if avant is null or avant->>'canal' <> 'manuel' then raise exception 'Seules les saisies manuelles de la régie sont modifiables ici'; end if;
  if avant->>'statut' = 'annule' then raise exception 'Don supprimé : modification impossible'; end if;
  begin
    v_montant := nullif(p->>'montant','')::numeric; v_table := nullif(p->>'table','')::int; v_le := nullif(p->>'le','')::timestamptz;
  exception when others then raise exception 'Données invalides' using errcode = '22023'; end;
  v_nature := coalesce(nullif(p->>'nature',''), avant->>'nature');
  if v_nature not in ('don','promesse') then raise exception 'Type invalide' using errcode = '22023'; end if;
  if p ? 'montant' and (v_montant is null or v_montant < 1 or v_montant > 1000000) then raise exception 'Montant invalide' using errcode = '22023'; end if;
  if nullif(p->>'moyen','') is not null and p->>'moyen' not in ('carte','cheque','especes','virement','paypal') then raise exception 'Moyen de paiement invalide' using errcode = '22023'; end if;
  update dons set
    montant_eur = coalesce(v_montant, montant_eur),
    moyen       = case when p ? 'moyen' then nullif(p->>'moyen','') else moyen end,
    table_num   = case when p ? 'table' then v_table else table_num end,
    numero_formulaire = case when p ? 'numero_formulaire' then _txt(p,'numero_formulaire', 40) else numero_formulaire end,
    prenom    = case when p ? 'prenom'    then _txt(p,'prenom')    else prenom end,
    nom       = case when p ? 'nom'       then _txt(p,'nom')       else nom end,
    telephone = case when p ? 'telephone' then _txt(p,'telephone', 30) else telephone end,
    email     = case when p ? 'email'     then _txt(p,'email', 200)     else email end,
    adresse   = case when p ? 'adresse'   then _txt(p,'adresse', 200)   else adresse end,
    commentaire = case when p ? 'commentaire' then _txt(p,'commentaire', 500) else commentaire end,
    projet      = case when p ? 'projet' then _projet(p->>'projet') else projet end,
    micro       = case when p ? 'micro'  then _txt(p,'micro', 500) else micro end,
    nature      = v_nature,
    -- Une promesse n'est pas affichée comme un don sur le grand écran : si un don affiché devient promesse, il repasse en « Saisie régie ».
    statut      = case when v_nature = 'promesse' and statut = 'affiche' then 'saisie_regie' else statut end,
    affiche_le  = case when v_nature = 'promesse' and statut = 'affiche' then null else affiche_le end,
    cree_le     = coalesce(v_le, cree_le),
    date_promesse = case when v_nature <> 'promesse' then null
                         when p ? 'date_promesse' then nullif(p->>'date_promesse','')::date else date_promesse end,
    modifie_le = now()
  where id = p_id;
  insert into historique (don_id, qui, action, avant, apres) values (p_id, qui, 'modification_saisie_regie', avant, p);
end $$;
revoke all on function public.modifier_saisie_regie(bigint,jsonb) from public, anon;
grant execute on function public.modifier_saisie_regie(bigint,jsonb) to authenticated;

-- Message pour le micro et projet : modifiables par toute l'équipe, quel que soit l'état du don (même validé ou affiché).
-- Chaque modification est gardée dans l'historique (avant / après, qui, quand).
create or replace function public.modifier_annonce(p_id bigint, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare qui text := _exiger(array['benevole','responsable','regie']); avant jsonb;
begin
  select jsonb_build_object('micro', micro, 'projet', projet, 'statut', statut) into avant from dons where id = p_id for update;
  if avant is null then raise exception 'Don introuvable'; end if;
  if avant->>'statut' in ('annule','paiement_echoue') then raise exception 'Don supprimé : modification impossible'; end if;
  update dons set
    micro  = case when p ? 'micro'  then _txt(p,'micro', 500) else micro end,
    projet = case when p ? 'projet' then _projet(p->>'projet') else projet end,
    modifie_le = now()
  where id = p_id;
  insert into historique (don_id, qui, action, avant, apres)
  select p_id, qui, 'modification_annonce', avant - 'statut', jsonb_build_object('micro', micro, 'projet', projet) from dons where id = p_id;
end $$;
revoke all on function public.modifier_annonce(bigint,jsonb) from public, anon;
grant execute on function public.modifier_annonce(bigint,jsonb) to authenticated;

revoke all on function public.modifier_don(bigint,jsonb), public.valider_benevole(bigint), public.valider_final(bigint), public.annuler_don(bigint,text),
  public.afficher_camembert(bigint,boolean), public.regler(jsonb), public.saisie_manuelle(jsonb),
  public._exiger(text[]), public._nouvelle_ref(text)
  from public, anon;
grant execute on function public.modifier_don(bigint,jsonb), public.valider_benevole(bigint), public.valider_final(bigint), public.annuler_don(bigint,text),
  public.afficher_camembert(bigint,boolean), public.regler(jsonb), public.saisie_manuelle(jsonb), public.mon_role()
  to authenticated;

-- =====================================================================
-- 3. Camembert : chiffres agrégés, sans aucune donnée personnelle (public)
-- =====================================================================
create or replace function public.camembert() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'objectif',        r.objectif_eur,
    'mode_promesses',  r.mode_promesses,
    'son_ecran',       r.son_ecran,
    'paillettes',      r.paillettes,                                        -- le grand écran public (sans compte) sait s'il doit jouer la fanfare
    'dons_total',      coalesce(sum(d.montant_eur) filter (where d.nature = 'don'), 0),
    'dons_nb',         count(*) filter (where d.nature = 'don'),
    'promesses_total', case when r.mode_promesses then coalesce(sum(d.montant_eur) filter (where d.nature = 'promesse'), 0) else 0 end,
    'promesses_nb',    case when r.mode_promesses then count(*) filter (where d.nature = 'promesse') else 0 end,
    'tranches',        coalesce(jsonb_agg(jsonb_build_object('montant', d.montant_eur, 'nature', d.nature)
                                  order by d.affiche_le nulls last, d.id)
                         filter (where d.id is not null), '[]'::jsonb)
  )
  from reglages r
  left join dons d on d.statut <> 'annule' and (
       (d.nature = 'don' and d.statut = 'affiche')                          -- dons passés en affichage par la régie
    or (d.nature = 'promesse' and d.statut = 'affiche' and r.mode_promesses))   -- promesses : cochées par la régie, et seulement si le mode est actif
  group by r.objectif_eur, r.mode_promesses, r.son_ecran, r.paillettes
$$;
revoke all on function public.camembert() from public;
grant execute on function public.camembert() to anon, authenticated;

-- =====================================================================
-- 4. Administration (rôle admin, réservé à Ben) : remise à zéro du matin du gala
-- Avant d'effacer, tout est copié dans « archives » (une ligne JSON par ligne effacée).
-- La page admin télécharge aussi un CSV avant d'appeler la fonction.
-- =====================================================================
create table if not exists public.archives (
  id          bigint generated always as identity primary key,
  lot         uuid not null,                -- une remise à zéro = un lot
  archive_le  timestamptz not null default now(),
  par         text not null,
  source      text not null,                -- 'dons', 'paiements', 'emails', 'historique'
  donnees     jsonb not null
);
alter table public.archives enable row level security;
revoke all on public.archives from anon, authenticated;

create or replace function public.reinitialiser_dons(p_confirmation text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_qui text := _exiger(array['admin']);
begin
  if mon_role() <> 'admin' then raise exception 'Accès refusé' using errcode = '42501'; end if;
  if p_confirmation is distinct from 'REMETTRE A ZERO' then
    raise exception 'Phrase de confirmation incorrecte' using errcode = '22023';
  end if;
  if (select gala_demarre from reglages limit 1) then raise exception 'Remise à zéro verrouillée : mode de sécurité du gala actif' using errcode = '42501'; end if;
  return _vider_dons(v_qui);
end $$;

-- Archive puis efface tous les dons (remise à zéro, démarrage du gala). Interne : pas appelable depuis le site.
create or replace function public._vider_dons(v_qui text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_lot uuid := gen_random_uuid(); n_dons int; n_pay int; n_mail int; n_hist int;
begin
  lock table dons, paiements, emails, historique in exclusive mode;
  insert into archives (lot, par, source, donnees) select v_lot, v_qui, 'dons', to_jsonb(d) from dons d;
  get diagnostics n_dons = row_count;
  insert into archives (lot, par, source, donnees) select v_lot, v_qui, 'paiements', to_jsonb(p) from paiements p;
  get diagnostics n_pay = row_count;
  insert into archives (lot, par, source, donnees) select v_lot, v_qui, 'emails', to_jsonb(e) from emails e;
  get diagnostics n_mail = row_count;
  insert into archives (lot, par, source, donnees) select v_lot, v_qui, 'historique', to_jsonb(h) from historique h;
  get diagnostics n_hist = row_count;
  delete from emails where true; delete from paiements where true; delete from historique where true; delete from dons where true;
  update reglages set mode_promesses = false where id;
  insert into historique (qui, action, apres)
  values (v_qui, 'remise_a_zero', jsonb_build_object('lot', v_lot, 'dons', n_dons, 'paiements', n_pay, 'emails', n_mail, 'historique', n_hist));
  return jsonb_build_object('lot', v_lot, 'dons', n_dons, 'paiements', n_pay, 'emails', n_mail, 'historique', n_hist);
end $$;

-- Liste des remises à zéro déjà faites (pour la page admin).
create or replace function public.archives_resume() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform _exiger(array['admin']);
  return coalesce((select jsonb_agg(x order by x->>'le' desc) from (
    select jsonb_build_object('lot', lot, 'le', min(archive_le), 'par', min(par),
                              'dons', count(*) filter (where source = 'dons')) x
      from archives group by lot) t), '[]'::jsonb);
end $$;

revoke all on function public.reinitialiser_dons(text), public.archives_resume(), public._vider_dons(text) from public, anon, authenticated;
grant execute on function public.reinitialiser_dons(text), public.archives_resume() to authenticated;

-- ---------- Comptes de l'équipe (page admin) ----------
-- Les comptes se créent dans Supabase > Authentication > Users (e-mail + mot de passe).
-- La page admin liste ensuite tous les comptes et permet de leur donner un nom et un rôle.
create or replace function public.admin_comptes() returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
begin
  perform _exiger(array['admin']);
  return coalesce((select jsonb_agg(jsonb_build_object(
      'user_id', u.id, 'email', u.email, 'cree_le', u.created_at, 'derniere_connexion', u.last_sign_in_at,
      'nom', p.nom, 'role', p.role) order by p.role nulls first, u.email)
    from auth.users u left join public.profils p on p.user_id = u.id), '[]'::jsonb);
end $$;

-- p_role : benevole, responsable, regie, admin — ou null pour retirer l'accès.
create or replace function public.admin_definir_role(p_user_id uuid, p_nom text, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare v_qui text := _exiger(array['admin']);
begin
  if p_user_id = auth.uid() and p_role is distinct from 'admin' then
    raise exception 'Vous ne pouvez pas retirer votre propre rôle admin' using errcode = '22023';
  end if;
  if p_role is null then
    delete from profils where user_id = p_user_id;
  else
    if nullif(btrim(p_nom), '') is null or length(btrim(p_nom)) > 80 then raise exception 'Nom obligatoire (80 caractères max.)' using errcode = '22023'; end if;
    insert into profils (user_id, nom, role) values (p_user_id, btrim(p_nom), p_role)
    on conflict (user_id) do update set nom = excluded.nom, role = excluded.role;
  end if;
  insert into historique (qui, action, apres) values (v_qui, 'compte', jsonb_build_object('user_id', p_user_id, 'nom', p_nom, 'role', p_role));
end $$;

revoke all on function public.admin_comptes(), public.admin_definir_role(uuid,text,text) from public, anon;
grant execute on function public.admin_comptes(), public.admin_definir_role(uuid,text,text) to authenticated;

-- Affecter une table à un compte (p_user_id null = table libre). Admin uniquement.
create or replace function public.admin_affecter(p_table int, p_user_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_qui text := _exiger(array['admin']);
begin
  if p_table is null or p_table < 1 or p_table > (select nb_tables from reglages) then raise exception 'Numéro de table invalide' using errcode = '22023'; end if;
  if p_user_id is null then
    delete from affectations where table_num = p_table;
  else
    if not exists (select 1 from profils where user_id = p_user_id) then raise exception 'Ce compte n''a pas de rôle' using errcode = '22023'; end if;
    insert into affectations (table_num, user_id) values (p_table, p_user_id)
    on conflict (table_num) do update set user_id = excluded.user_id, le = now();
  end if;
  insert into historique (qui, action, apres) values (v_qui, 'affectation_table', jsonb_build_object('table', p_table, 'user_id', p_user_id));
end $$;
revoke all on function public.admin_affecter(int,uuid) from public, anon;
grant execute on function public.admin_affecter(int,uuid) to authenticated;

-- Nombre de tables pour le formulaire public (la table reglages n'est pas lisible sans compte).
create or replace function public.nb_tables() returns int
language sql stable security definer set search_path = public as
$$ select coalesce((select nb_tables from reglages), 15) $$;
grant execute on function public.nb_tables() to anon, authenticated;
-- Formulaire public : nombre de tables et leurs noms facultatifs.
create or replace function public.tables_publiques() returns jsonb
language sql stable security definer set search_path = public as
$$ select jsonb_build_object('nb', coalesce((select nb_tables from reglages limit 1), 15), 'noms', coalesce((select noms_tables from reglages limit 1), '{}'::jsonb)) $$;
grant execute on function public.tables_publiques() to anon, authenticated;

-- ---------- Mode démo (page admin) ----------
-- Lu par toutes les pages, même sans être connecté : true = démonstration (données fictives,
-- choix du rôle, formulaire simulé). La page admin, elle, reste toujours sur la vraie base.
create or replace function public.mode_demo() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce((select mode_demo from reglages), false) $$;

create or replace function public.admin_mode_demo(p_oui boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_qui text := _exiger(array['admin']);
begin
  if p_oui and (select gala_demarre from reglages limit 1) then raise exception 'Mode démo verrouillé : mode de sécurité du gala actif' using errcode = '42501'; end if;
  update reglages set mode_demo = p_oui where id;
  insert into historique (qui, action, apres) values (v_qui, 'mode_demo', jsonb_build_object('actif', p_oui));
end $$;

revoke all on function public.mode_demo(), public.admin_mode_demo(boolean) from public, anon;
grant execute on function public.mode_demo() to anon, authenticated;
grant execute on function public.admin_mode_demo(boolean) to authenticated;

-- ---------- Paiement en ligne et mode gala (page admin) ----------
create or replace function public.admin_paiement(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_qui text := _exiger(array['admin']); v_mode text := nullif(p->>'mode','');
begin
  if mon_role() <> 'admin' then raise exception 'Accès refusé' using errcode = '42501'; end if;
  if v_mode is not null and v_mode not in ('test','live') then raise exception 'Mode invalide' using errcode = '22023'; end if;
  if v_mode = 'test' and (select gala_demarre from reglages limit 1) then raise exception 'Mode test verrouillé : mode de sécurité du gala actif (paiement réel obligatoire)' using errcode = '42501'; end if;
  update reglages set paiement_en_ligne = coalesce((p->>'actif')::boolean, paiement_en_ligne),
                      paiement_mode = coalesce(v_mode, paiement_mode) where id;
  insert into historique (qui, action, apres) values (v_qui, 'paiement_en_ligne', p);
end $$;

-- Mode de sécurité du gala : paiement en mode réel forcé, démo coupée ; verrouille le mode démo, le mode test et la remise à zéro. Les dons ne sont pas touchés.
create or replace function public.admin_gala(p_oui boolean, p_confirmation text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_qui text := _exiger(array['admin']); v_res jsonb := '{}'::jsonb;
begin
  if mon_role() <> 'admin' then raise exception 'Accès refusé' using errcode = '42501'; end if;
  if p_oui then
    if p_confirmation is distinct from 'ACTIVER LE MODE SECURITE' then raise exception 'Phrase de confirmation incorrecte' using errcode = '22023'; end if;
    if (select gala_demarre from reglages limit 1) then return jsonb_build_object('deja', true); end if;
    update reglages set gala_demarre = true, gala_demarre_le = now(), paiement_mode = 'live', mode_demo = false where id;
  else
    if p_confirmation is distinct from 'ARRETER LE MODE SECURITE' then raise exception 'Phrase de confirmation incorrecte' using errcode = '22023'; end if;
    update reglages set gala_demarre = false where id;
  end if;
  insert into historique (qui, action, apres) values (v_qui, case when p_oui then 'gala_demarre' else 'gala_arrete' end, v_res);
  return v_res;
end $$;

-- ---------- Test live privé (réservé au compte propriétaire, Nour) ----------
-- Le propriétaire est reconnu par l'e-mail de son jeton de connexion (en plus du rôle admin pour les réglages).
create or replace function public._proprio() returns boolean
language sql stable set search_path = public as
$$ select lower(coalesce(auth.email(), '')) = 'nour.benharkat@gmail.com' $$;

-- p_minutes > 0 : active pour cette durée (240 min maximum) ; 0 ou null : désactive.
create or replace function public.admin_paiement_prive(p_minutes int) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare v_qui text := _exiger(array['admin']); v_fin timestamptz;
begin
  if mon_role() <> 'admin' or not _proprio() then raise exception 'Réservé au compte propriétaire' using errcode = '42501'; end if;
  if coalesce(p_minutes, 0) > 0 then
    if (select gala_demarre from reglages limit 1) then raise exception 'Test live privé verrouillé : mode de sécurité du gala actif' using errcode = '42501'; end if;
    v_fin := now() + make_interval(mins => least(p_minutes, 240));
  end if;
  update reglages set paiement_prive_jusqua = v_fin where id;
  insert into historique (qui, action, apres) values (v_qui, 'paiement_prive', jsonb_build_object('jusqua', v_fin));
  return v_fin;
end $$;
revoke all on function public._proprio(), public.admin_paiement_prive(int) from public, anon;
grant execute on function public._proprio() to authenticated;
grant execute on function public.admin_paiement_prive(int) to authenticated;

-- Formulaire public : tables (nombre, noms) et paiement en ligne (actif, mode). Aucune donnée personnelle.
-- Test live privé actif : paiement en ligne coupé pour tout le monde, sauf pour le propriétaire (en clé live).
create or replace function public.config_publique() returns jsonb
language sql stable security definer set search_path = public as
$$ select jsonb_build_object('nb', coalesce(r.nb_tables, 15), 'noms', coalesce(r.noms_tables, '{}'::jsonb),
                             'paiement_en_ligne', case when p.prive then p.moi else r.paiement_en_ligne end,
                             'paiement_mode',     case when p.prive then 'live' else r.paiement_mode end,
                             'paiement_prive',    p.prive and p.moi,
                             'projets', coalesce(r.projets, '[]'::jsonb))
     from reglages r, lateral (select coalesce(r.paiement_prive_jusqua > now(), false) as prive, _proprio() as moi) p limit 1 $$;

revoke all on function public.admin_paiement(jsonb), public.admin_gala(boolean,text) from public, anon;
grant execute on function public.admin_paiement(jsonb), public.admin_gala(boolean,text) to authenticated;
grant execute on function public.config_publique() to anon, authenticated;

-- ---------- Rapprochement : une seule vérification globale par minute ----------
-- Plusieurs appareils de l'équipe peuvent demander le rapprochement en même temps :
-- un seul obtient le tour (mise à jour atomique), les autres repartent sans rien faire.
create or replace function public.prendre_tour_rapprochement() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update reglages set dernier_rapprochement = now()
   where id and (dernier_rapprochement is null or dernier_rapprochement < now() - interval '55 seconds');
  return found;
end $$;
revoke all on function public.prendre_tour_rapprochement() from public, anon, authenticated;

-- ---------- Statistiques de fréquentation (anonymes) ----------
-- Aucune donnée personnelle : identifiants aléatoires créés par le navigateur (visiteur, visite, parcours),
-- pas d'adresse IP, pas de nom ni d'e-mail. Lecture réservée à admin, responsable et régie (page stats.html).
create table if not exists public.evenements (
  id         bigserial primary key,
  le         timestamptz not null default now(),
  visiteur   text not null,
  session    text not null,
  parcours   text,
  type       text not null check (type in ('vue','etape','erreur')),
  page       text not null,
  url        text,
  etape      text,
  detail     jsonb,
  appareil   text,
  navigateur text,
  provenance text
);
alter table public.evenements add column if not exists site text;   -- site visité : nourben.github.io, gala-imar.pages.dev…
create index if not exists evenements_le_idx on public.evenements (le);
create index if not exists evenements_session_idx on public.evenements (session, le);
alter table public.evenements enable row level security;     -- aucune politique : accès uniquement par les fonctions ci-dessous
revoke all on public.evenements from anon, authenticated;

-- Écriture (toutes les pages, sans compte) : lot de 25 événements maximum, champs tronqués, 600 événements par visite et par heure maximum.
create or replace function public.suivre(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare e jsonb; v_det jsonb;
begin
  if jsonb_typeof(p) <> 'array' then return; end if;
  for e in select value from jsonb_array_elements(p) limit 25 loop
    if coalesce(e->>'type','') not in ('vue','etape','erreur') or coalesce(e->>'session','') = '' or coalesce(e->>'visiteur','') = '' then continue; end if;
    if (select count(*) from evenements where session = left(e->>'session',40) and le > now() - interval '1 hour') >= 600 then return; end if;
    v_det := case when jsonb_typeof(e->'detail') = 'object' and length((e->'detail')::text) <= 2000 then e->'detail'
                  when e ? 'detail' then jsonb_build_object('tronque', left((e->'detail')::text, 1500)) end;
    insert into evenements (visiteur, session, parcours, type, page, url, etape, detail, appareil, navigateur, provenance, site)
    values (left(e->>'visiteur',40), left(e->>'session',40), left(e->>'parcours',40), e->>'type', left(coalesce(e->>'page','?'),40),
            left(e->>'url',200), left(e->>'etape',60), v_det, left(e->>'appareil',20), left(e->>'navigateur',30), left(e->>'provenance',100), left(e->>'site',100));
  end loop;
end $$;
revoke all on function public.suivre(jsonb) from public;
grant execute on function public.suivre(jsonb) to anon, authenticated;

-- Lecture pour la page stats : événements depuis une date (50 000 au plus, les plus récents).
create or replace function public.stats_evenements(p_depuis timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform _exiger(array['responsable','regie']);
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.le) from (
    select le, visiteur, session, parcours, type, page, url, etape, detail, appareil, navigateur, provenance, site
      from evenements where le >= coalesce(p_depuis, '-infinity') order by le desc limit 50000) x), '[]'::jsonb);
end $$;
revoke all on function public.stats_evenements(timestamptz) from public, anon;
grant execute on function public.stats_evenements(timestamptz) to authenticated;

-- Vider les statistiques (admin, phrase de confirmation).
create or replace function public.vider_stats(p_confirmation text) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_qui text := _exiger(array['admin']); n bigint;
begin
  if mon_role() <> 'admin' then raise exception 'Accès refusé' using errcode = '42501'; end if;
  if p_confirmation is distinct from 'VIDER LES STATS' then raise exception 'Phrase de confirmation incorrecte' using errcode = '22023'; end if;
  delete from evenements where id > 0; get diagnostics n = row_count;
  insert into historique (qui, action, apres) values (v_qui, 'vider_stats', jsonb_build_object('lignes', n));
  return n;
end $$;
revoke all on function public.vider_stats(text) from public, anon;
grant execute on function public.vider_stats(text) to authenticated;

-- Alerte équipe : le paiement en ligne échoue côté site (Mollie injoignable, clé invalide…) plusieurs fois en 10 minutes.
create or replace function public.alerte_paiement() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform _exiger(array['responsable','regie']);
  return (select jsonb_build_object('nb', count(*), 'dernier', max(le)) from evenements
           where type = 'erreur' and detail->>'genre' = 'paiement' and le > now() - interval '10 minutes');
end $$;
revoke all on function public.alerte_paiement() from public, anon;
grant execute on function public.alerte_paiement() to authenticated;
