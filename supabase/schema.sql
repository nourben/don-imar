-- =====================================================================
-- Base des dons — Gala IMAR-ONG
-- À exécuter une fois dans Supabase > SQL Editor (projet vide).
-- Principe : le site public et les pages internes n'écrivent JAMAIS
-- directement dans les tables. Tout passe par des fonctions qui vérifient
-- les droits et gardent un historique.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Réglages (une seule ligne) ----------
create table if not exists public.reglages (
  id             boolean primary key default true check (id),
  objectif_eur   numeric(12,2) not null default 700000,
  mode_promesses boolean not null default false,   -- la régie affiche les promesses sur le camembert
  nb_tables      int not null default 15
);
insert into public.reglages default values on conflict do nothing;

-- ---------- Profils des bénévoles ----------
-- Un compte Supabase Auth par personne ; son rôle est donné ici par un administrateur.
create table if not exists public.profils (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nom     text not null,
  role    text not null check (role in ('benevole','responsable','regie'))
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
  moyen          text check (moyen in ('carte','cheque','especes','virement')),
  paiement_en_ligne boolean not null default false,
  table_num      int check (table_num between 1 and 999),
  numero_formulaire text,                      -- n° du formulaire papier (saisie manuelle)
  date_promesse  date,                         -- promesse : date prévue du virement
  rappel_mail    boolean not null default false,
  raison_sociale text, siret text,
  prenom text, nom text, telephone text, email text,
  recu_fiscal    boolean not null default false,
  adresse text, code_postal text, ville text,
  commentaire    text,
  -- Cycle de vie : enregistre (donateur) -> valide_benevole (bénévole) -> valide_final (responsable)
  --                -> affiche (régie : visible sur le camembert). annule possible jusqu'à valide_final.
  -- Saisie manuelle de la régie : statut à part « saisie_regie », sans validation, à rapprocher après coup.
  statut         text not null default 'enregistre'
                 check (statut in ('enregistre','valide_benevole','valide_final','saisie_regie','affiche','annule')),
  benevole_le    timestamptz,
  benevole_par   text,
  valide_le      timestamptz,                  -- validation finale
  valide_par     text,                         -- nom du responsable, ou « SumUp en ligne »
  affiche_le     timestamptz,
  rapproche_le   timestamptz,                  -- saisie régie rapprochée d'une autre donnée
  rapproche_par  text,
  rapproche_note text,
  rapproche_don  bigint references public.dons(id),   -- autre don correspondant (ex. le même don saisi sur le site)
  modifie_le     timestamptz
);
create index if not exists dons_suivi on public.dons (table_num, cree_le) where statut in ('enregistre','valide_benevole');
create index if not exists dons_valides on public.dons (montant_eur desc) where statut in ('valide_final','saisie_regie','affiche');
create index if not exists dons_a_rapprocher on public.dons (cree_le) where canal = 'manuel' and rapproche_le is null and statut <> 'annule';

-- ---------- Tentatives de paiement SumUp ----------
create table if not exists public.paiements (
  id           bigint generated always as identity primary key,
  don_id       bigint not null references public.dons(id),
  cree_le      timestamptz not null default now(),
  checkout_id  text not null unique,
  checkout_ref text not null unique,
  url          text,
  statut       text not null default 'PENDING'   -- tel que lu chez SumUp
);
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
create policy lire_dons      on public.dons       for select to authenticated using (mon_role() is not null);
create policy lire_paiements on public.paiements  for select to authenticated using (mon_role() is not null);
create policy lire_reglages  on public.reglages   for select to authenticated using (mon_role() is not null);
create policy lire_histo     on public.historique for select to authenticated using (mon_role() is not null);
create policy lire_profil    on public.profils    for select to authenticated using (user_id = auth.uid() or mon_role() = 'regie');

-- Mises à jour en direct sur les pages internes.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.dons, public.reglages;
  end if;
end $$;

-- ---------- Outils internes ----------
create or replace function public._exiger(roles text[]) returns text
language plpgsql stable security definer set search_path = public as $$
declare r text := mon_role();
begin
  if r is null or not (r = any(roles)) then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  return coalesce(mon_nom(), r);
end $$;

create or replace function public._nouvelle_ref(prefixe text) returns text
language sql volatile as
$$ select prefixe || '-' || upper(substr(encode(gen_random_bytes(4),'hex'),1,6)) $$;

-- =====================================================================
-- 1. Site public (appelé par la fonction serveur « don » avec la clé service)
-- =====================================================================
create or replace function public.enregistrer_don(d jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  ref text; v_id bigint;
  v_nature text := coalesce(d->>'nature','don');
  v_moyen  text := d->>'moyen';
begin
  if v_nature = 'promesse' then v_moyen := 'virement'; end if;   -- promesses : virement uniquement
  if v_nature = 'promesse' and (d->>'date_promesse') is null then
    raise exception 'date_promesse manquante';
  end if;

  insert into dons (client_id, reference, nature, canal, type_donateur, montant_eur, moyen,
                    paiement_en_ligne, table_num, date_promesse, rappel_mail,
                    raison_sociale, siret, prenom, nom, telephone, email,
                    recu_fiscal, adresse, code_postal, ville)
  values ((d->>'client_id')::uuid,
          _nouvelle_ref(case when v_nature = 'promesse' then 'PRO' else 'DON' end),
          v_nature, 'site', d->>'type', (d->>'montant')::numeric, v_moyen,
          v_moyen = 'carte' and coalesce((d->>'en_ligne')::boolean,false),
          nullif(d->>'table','')::int, nullif(d->>'date_promesse','')::date,
          coalesce((d->>'rappel_mail')::boolean,false),
          nullif(d->>'raison_sociale',''), nullif(d->>'siret',''),
          d->>'prenom', d->>'nom', d->>'telephone', d->>'email',
          coalesce((d->>'recu')::boolean,false),
          nullif(d->>'adresse',''), nullif(d->>'code_postal',''), nullif(d->>'ville',''))
  on conflict (client_id) do nothing
  returning id, reference into v_id, ref;

  if v_id is null then  -- renvoi du même don : on rend la même référence
    select reference into ref from dons where client_id = (d->>'client_id')::uuid;
    return ref;
  end if;

  insert into historique (don_id, qui, action, apres) values (v_id, 'site', 'creation', d - 'client_id');

  -- Confirmation immédiate sauf carte en ligne (envoyée après confirmation SumUp).
  if not (v_moyen = 'carte' and coalesce((d->>'en_ligne')::boolean,false)) then
    insert into emails (don_id, modele) values (v_id, case when v_nature = 'promesse' then 'promesse_enregistree' else 'don_enregistre' end);
  end if;
  if v_nature = 'promesse' and coalesce((d->>'rappel_mail')::boolean,false) then
    insert into emails (don_id, modele, envoyer_apres)
    values (v_id, 'promesse_rappel', ((d->>'date_promesse')::date - 1)::timestamptz + interval '9 hours');
  end if;
  return ref;
end $$;

-- Paiement en ligne confirmé par SumUp (appelée par les fonctions serveur).
create or replace function public.paiement_confirme(p_checkout_id text, p_statut text) returns void
language plpgsql security definer set search_path = public as $$
declare v_don bigint;
begin
  update paiements set statut = p_statut where checkout_id = p_checkout_id returning don_id into v_don;
  if v_don is null or p_statut <> 'PAID' then return; end if;
  update dons set statut = 'valide_final', valide_le = now(), valide_par = 'SumUp en ligne'
   where id = v_don and statut in ('enregistre','valide_benevole');
  if found then
    insert into historique (don_id, qui, action, apres) values (v_don, 'SumUp', 'validation', jsonb_build_object('checkout_id', p_checkout_id));
    insert into emails (don_id, modele) values (v_don, 'paiement_recu') on conflict do nothing;
  end if;
end $$;

revoke all on function public.enregistrer_don(jsonb), public.paiement_confirme(text,text)
  from public, anon, authenticated;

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
    numero_formulaire = case when p ? 'numero_formulaire' then nullif(p->>'numero_formulaire','') else numero_formulaire end,
    prenom    = case when p ? 'prenom'    then nullif(p->>'prenom','')    else prenom end,
    nom       = case when p ? 'nom'       then nullif(p->>'nom','')       else nom end,
    telephone = case when p ? 'telephone' then nullif(p->>'telephone','') else telephone end,
    email     = case when p ? 'email'     then nullif(p->>'email','')     else email end,
    raison_sociale = case when p ? 'raison_sociale' then nullif(p->>'raison_sociale','') else raison_sociale end,
    adresse   = case when p ? 'adresse'   then nullif(p->>'adresse','')   else adresse end,
    code_postal = case when p ? 'code_postal' then nullif(p->>'code_postal','') else code_postal end,
    ville     = case when p ? 'ville'     then nullif(p->>'ville','')     else ville end,
    recu_fiscal = coalesce((p->>'recu')::boolean, recu_fiscal),
    commentaire = case when p ? 'commentaire' then nullif(p->>'commentaire','') else commentaire end,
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

-- Annuler / rétablir : responsable ou régie.
create or replace function public.annuler_don(p_id bigint, p_motif text) returns void
language plpgsql security definer set search_path = public as $$
declare qui text := _exiger(array['responsable','regie']);
begin
  update dons set statut = 'annule', modifie_le = now()
   where id = p_id and statut in ('enregistre','valide_benevole','valide_final','saisie_regie');
  if not found then raise exception 'Don introuvable, déjà annulé ou affiché (le retirer du camembert d''abord)'; end if;
  insert into historique (don_id, qui, action, apres) values (p_id, qui, 'annulation', jsonb_build_object('motif', p_motif));
end $$;

-- Étape 4 : la régie affiche un don validé sur le camembert (ou le retire : retour à valide_final).
create or replace function public.afficher_camembert(p_id bigint, p_oui boolean) returns void
language plpgsql security definer set search_path = public as $$
declare qui text := _exiger(array['regie']);
begin
  if p_oui then
    update dons set statut = 'affiche', affiche_le = now()
     where id = p_id and statut in ('valide_final','saisie_regie') and nature = 'don';
  else   -- retour à l'état précédent : saisie régie pour une saisie manuelle, sinon validé final
    update dons set statut = case when canal = 'manuel' then 'saisie_regie' else 'valide_final' end, affiche_le = null
     where id = p_id and statut = 'affiche';
  end if;
  if not found then raise exception 'Seuls les dons validés en final ou saisis par la régie peuvent être affichés'; end if;
  insert into historique (don_id, qui, action, apres) values (p_id, qui, 'camembert', jsonb_build_object('affiche', p_oui));
end $$;

-- Régie : mode promesses et réglages.
create or replace function public.regler(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare qui text := _exiger(array['regie']);
begin
  update reglages set
    mode_promesses = coalesce((p->>'mode_promesses')::boolean, mode_promesses),
    objectif_eur   = coalesce((p->>'objectif_eur')::numeric, objectif_eur),
    nb_tables      = coalesce((p->>'nb_tables')::int, nb_tables);
  insert into historique (qui, action, apres) values (qui, 'reglages', p);
end $$;

-- Régie : saisie manuelle en mode dégradé (seul le montant est obligatoire).
-- Pas de validation : statut « saisie_regie », à rapprocher après coup (rapprocher_saisie).
create or replace function public.saisie_manuelle(p jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare qui text := _exiger(array['regie']); ref text; v_id bigint;
begin
  if nullif(p->>'montant','') is null then raise exception 'Montant obligatoire'; end if;
  insert into dons (reference, nature, canal, montant_eur, moyen, table_num, numero_formulaire,
                    prenom, nom, email, telephone, adresse, commentaire, cree_le,
                    statut, valide_le, valide_par, date_promesse)
  values (_nouvelle_ref(case when p->>'nature' = 'promesse' then 'PRO' else 'MAN' end),
          coalesce(nullif(p->>'nature',''),'don'), 'manuel', (p->>'montant')::numeric, nullif(p->>'moyen',''),
          nullif(p->>'table','')::int, nullif(p->>'numero_formulaire',''),
          nullif(p->>'prenom',''), nullif(p->>'nom',''), nullif(p->>'email',''), nullif(p->>'telephone',''),
          nullif(p->>'adresse',''), nullif(p->>'commentaire',''),
          coalesce(nullif(p->>'le','')::timestamptz, now()),
          'saisie_regie', null, null,
          nullif(p->>'date_promesse','')::date)
  returning id, reference into v_id, ref;
  insert into historique (don_id, qui, action, apres) values (v_id, qui, 'saisie_manuelle', p);
  return ref;
end $$;

-- Rapprocher une saisie régie d'une autre donnée (formulaire papier, don du site, relevé…).
create or replace function public.rapprocher_saisie(p_id bigint, p_don_lie bigint, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare qui text := _exiger(array['responsable','regie']);
begin
  if p_don_lie = p_id then raise exception 'Un don ne peut pas être rapproché de lui-même'; end if;
  update dons set rapproche_le = now(), rapproche_par = qui, rapproche_note = nullif(p_note,''), rapproche_don = p_don_lie
   where id = p_id and canal = 'manuel' and rapproche_le is null;
  if not found then raise exception 'Saisie introuvable ou déjà rapprochée'; end if;
  insert into historique (don_id, qui, action, apres) values (p_id, qui, 'rapprochement', jsonb_build_object('don_lie', p_don_lie, 'note', p_note));
end $$;

-- Annuler un rapprochement fait par erreur.
create or replace function public.annuler_rapprochement(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare qui text := _exiger(array['responsable','regie']);
begin
  update dons set rapproche_le = null, rapproche_par = null, rapproche_note = null, rapproche_don = null
   where id = p_id and rapproche_le is not null;
  if not found then raise exception 'Ce don n''est pas rapproché'; end if;
  insert into historique (don_id, qui, action) values (p_id, qui, 'annulation_rapprochement');
end $$;

revoke all on function public.modifier_don(bigint,jsonb), public.valider_benevole(bigint), public.valider_final(bigint), public.annuler_don(bigint,text),
  public.afficher_camembert(bigint,boolean), public.regler(jsonb), public.saisie_manuelle(jsonb),
  public._exiger(text[]), public._nouvelle_ref(text),
  public.rapprocher_saisie(bigint,bigint,text), public.annuler_rapprochement(bigint)
  from public, anon;
grant execute on function public.modifier_don(bigint,jsonb), public.valider_benevole(bigint), public.valider_final(bigint), public.annuler_don(bigint,text),
  public.afficher_camembert(bigint,boolean), public.regler(jsonb), public.saisie_manuelle(jsonb), public.mon_role(),
  public.rapprocher_saisie(bigint,bigint,text), public.annuler_rapprochement(bigint)
  to authenticated;

-- =====================================================================
-- 3. Camembert : chiffres agrégés, sans aucune donnée personnelle (public)
-- =====================================================================
create or replace function public.camembert() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'objectif',        r.objectif_eur,
    'mode_promesses',  r.mode_promesses,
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
    or (d.nature = 'promesse' and r.mode_promesses))                       -- promesses : toutes, si le mode est actif
  group by r.objectif_eur, r.mode_promesses
$$;
revoke all on function public.camembert() from public;
grant execute on function public.camembert() to anon, authenticated;
