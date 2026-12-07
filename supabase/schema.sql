-- Schéma des dons — Gala IMAR-ONG (12 décembre)
-- À exécuter une fois dans Supabase > SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.dons (
  id            bigint generated always as identity primary key,
  client_id     uuid not null unique,            -- généré par le téléphone : un renvoi ne crée jamais de doublon
  reference     text not null unique,            -- DON-XXXXXX, affichée au donateur
  cree_le       timestamptz not null default now(),
  type_donateur text not null check (type_donateur in ('perso','pro','asso')),
  montant_eur   numeric(10,2) not null check (montant_eur > 0 and montant_eur <= 1000000),
  moyen         text not null check (moyen in ('carte','cheque','especes','virement')),
  statut        text not null default 'promesse' check (statut in ('promesse','encaisse','annule')),
  encaisse_le   timestamptz,
  encaisse_par  text,                            -- nom du bénévole
  raison_sociale text, siret text,
  prenom text not null, nom text not null,
  telephone text not null, email text not null,
  recu_fiscal   boolean not null default false,
  adresse text, code_postal text, ville text,
  notes text,
  paiement_en_ligne boolean not null default false  -- carte payée sur la page SumUp (sinon terminal bénévole)
);

-- Chaque tentative de paiement en ligne SumUp (un donateur peut réessayer : on garde toutes les tentatives,
-- pour qu'un paiement abouti ne soit jamais oublié).
create table if not exists public.paiements (
  id            bigint generated always as identity primary key,
  don_id        bigint not null references public.dons(id),
  cree_le       timestamptz not null default now(),
  checkout_id   text not null unique,
  checkout_ref  text not null unique,
  url           text,
  statut        text not null default 'PENDING'  -- tel que lu chez SumUp : PENDING / PAID / FAILED / EXPIRED
);
create index if not exists paiements_en_attente on public.paiements (cree_le) where statut = 'PENDING';
alter table public.paiements enable row level security;
revoke all on public.paiements from anon, authenticated;

-- Personne ne lit ni n'écrit directement la table depuis le site.
alter table public.dons enable row level security;
revoke all on public.dons from anon, authenticated;

-- Enregistrer un don (idempotent). Appelée uniquement par la fonction serveur « don »
-- avec la clé service : le site public n'appelle jamais la base directement.
create or replace function public.enregistrer_don(d jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare ref text;
begin
  insert into dons (client_id, reference, type_donateur, montant_eur, moyen,
                    raison_sociale, siret, prenom, nom, telephone, email,
                    recu_fiscal, adresse, code_postal, ville, paiement_en_ligne)
  values ((d->>'client_id')::uuid,
          'DON-' || upper(substr(encode(gen_random_bytes(4),'hex'),1,6)),
          d->>'type', (d->>'montant')::numeric, d->>'moyen',
          nullif(d->>'raison_sociale',''), nullif(d->>'siret',''),
          d->>'prenom', d->>'nom', d->>'telephone', d->>'email',
          coalesce((d->>'recu')::boolean,false),
          nullif(d->>'adresse',''), nullif(d->>'code_postal',''), nullif(d->>'ville',''),
          coalesce((d->>'en_ligne')::boolean,false))
  on conflict (client_id) do nothing;

  select reference into ref from dons where client_id = (d->>'client_id')::uuid;
  return ref;
end $$;

revoke all on function public.enregistrer_don(jsonb) from public, anon, authenticated;
