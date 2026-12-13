-- Secret Santa de la famille : base de données (version 2)
-- À coller dans Supabase > SQL Editor, puis "Run". Peut être relancé sans rien perdre.
--
-- Principe de sécurité :
--   * les tables sont fermées à tout le monde (RLS sans aucune règle) ;
--   * le site ne passe que par les fonctions ci-dessous ;
--   * le mot de passe administrateur est haché (bcrypt), 5 essais ratés bloquent 15 minutes ;
--   * le tirage est fait ici, côté serveur, et n'est jamais envoyé en entier à un navigateur ;
--   * une enveloppe ouverte est liée à l'appareil qui l'a ouverte ;
--   * l'administrateur voit qui a ouvert, jamais qui offre à qui.

create extension if not exists pgcrypto with schema extensions;

-- ---------- ménage de la version 1 ----------
drop function if exists public.santa_create(text[]);
drop function if exists public.santa_get(text);
drop function if exists public.santa_admin_status(text, text);
drop function if exists public.santa_admin_reset(text, text, uuid);
drop function if exists public.santa_admin_redraw(text, text);
drop function if exists public.santa_admin_delete(text, text);
drop function if exists public.santa_check_admin(text, text);
drop function if exists public.santa_assign(text);
drop table if exists public.santa_people;
drop table if exists public.santa_draws;

-- ---------- tables ----------
create table if not exists public.santa_config (
  id            int primary key default 1 check (id = 1),
  pass_hash     text,
  fails         int not null default 0,
  locked_until  timestamptz,
  drawn         boolean not null default false
);
insert into public.santa_config(id) values (1) on conflict do nothing;

create table if not exists public.santa_sessions (
  token_hash  text primary key,
  expires_at  timestamptz not null
);

create table if not exists public.santa_members (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  name_key     text not null unique,
  added_at     timestamptz not null default clock_timestamp(),
  gives_to     uuid,
  opened_at    timestamptz,
  device_hash  text
);

alter table public.santa_config   enable row level security;
alter table public.santa_sessions enable row level security;
alter table public.santa_members  enable row level security;
revoke all on public.santa_config, public.santa_sessions, public.santa_members from public, anon, authenticated;

-- ---------- fonctions internes (non appelables depuis le site) ----------

create or replace function public.santa_hash(p text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select encode(sha256(convert_to(p, 'UTF8')), 'hex');
$$;

-- "  Élodie " et "elodie" désignent la même personne.
create or replace function public.santa_key(p text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select translate(lower(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'))),
                   'àâäáãåçéèêëíìîïñóòôöõúùûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy');
$$;

create or replace function public.santa_auth(p_token text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_token is null or not exists (
    select 1 from santa_sessions where token_hash = santa_hash(p_token) and expires_at > now()
  ) then
    raise exception 'forbidden';
  end if;
end $$;

create or replace function public.santa_new_session() returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  delete from santa_sessions where expires_at < now();
  insert into santa_sessions(token_hash, expires_at) values (santa_hash(v), now() + interval '30 days');
  return v;
end $$;

-- Tirage : tout le monde est mélangé puis placé en cercle, chacun offre au suivant.
-- Personne ne peut donc se tirer soi-même.
create or replace function public.santa_assign() returns void
language sql security definer set search_path = public, pg_temp as $$
  with o as (
    select id, row_number() over (order by gen_random_uuid()) as rn, count(*) over () as n
    from santa_members
  )
  update santa_members m
     set gives_to = o2.id, opened_at = null, device_hash = null
    from o o1 join o o2 on o2.rn = (o1.rn % o1.n) + 1
   where m.id = o1.id;
$$;

create or replace function public.santa_state_json() returns json
language sql stable security definer set search_path = public, pg_temp as $$
  select json_build_object(
    'drawn', (select drawn from santa_config where id = 1),
    'people', coalesce((select json_agg(json_build_object('id', id, 'name', name, 'opened_at', opened_at) order by added_at, name)
                        from santa_members), '[]'::json));
$$;

-- ---------- fonctions publiques : les invités ----------

create or replace function public.santa_status() returns json
language sql stable security definer set search_path = public, pg_temp as $$
  select json_build_object('drawn', drawn, 'has_admin', pass_hash is not null) from santa_config where id = 1;
$$;

-- La liste des prénoms, visible une fois le tirage lancé, pour que chacun choisisse le sien.
create or replace function public.santa_list() returns json
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (select drawn from santa_config where id = 1) then raise exception 'not_drawn'; end if;
  return (select coalesce(json_agg(json_build_object('id', id, 'name', name, 'opened', opened_at is not null) order by added_at, name), '[]'::json)
          from santa_members);
end $$;

create or replace function public.santa_find(p_name text) returns json
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare m santa_members;
begin
  if not (select drawn from santa_config where id = 1) then raise exception 'not_drawn'; end if;
  select * into m from santa_members where name_key = santa_key(p_name);
  if not found then raise exception 'unknown_name'; end if;
  return json_build_object('id', m.id, 'name', m.name, 'opened', m.opened_at is not null);
end $$;

create or replace function public.santa_open(p_person uuid, p_device text) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_to     uuid;
  v_hash   text;
  v_first  boolean := false;
  v_name   text;
begin
  if p_device is null or char_length(p_device) < 20 or char_length(p_device) > 100 then
    raise exception 'bad_device';
  end if;
  if not (select drawn from santa_config where id = 1) then raise exception 'not_drawn'; end if;

  -- Un appareil ne tire que pour un seul prénom.
  if exists (select 1 from santa_members where device_hash = santa_hash(p_device) and id <> p_person) then
    raise exception 'device_used';
  end if;

  update santa_members
     set opened_at = now(), device_hash = santa_hash(p_device)
   where id = p_person and opened_at is null
  returning gives_to into v_to;

  if found then
    v_first := true;
  else
    select gives_to, device_hash into v_to, v_hash from santa_members where id = p_person;
    if not found then raise exception 'not_found'; end if;
    if v_hash is distinct from santa_hash(p_device) then raise exception 'already_opened'; end if;
  end if;

  select name into v_name from santa_members where id = v_to;
  return json_build_object('to', v_name, 'first', v_first);
end $$;

-- ---------- fonctions publiques : connexion administrateur ----------

-- Première connexion : la personne qui crée le mot de passe devient l'administrateur.
create or replace function public.santa_admin_setup(p_password text) returns json
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if p_password is null or char_length(p_password) < 8 or char_length(p_password) > 72 then
    raise exception 'weak_password';
  end if;
  update santa_config set pass_hash = crypt(p_password, gen_salt('bf', 10)), fails = 0, locked_until = null
   where id = 1 and pass_hash is null;
  if not found then raise exception 'admin_exists'; end if;
  return json_build_object('ok', true, 'token', santa_new_session());
end $$;

-- Renvoie {ok:false} au lieu d'une erreur pour que le compteur d'essais ratés soit bien enregistré.
create or replace function public.santa_admin_login(p_password text) returns json
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c santa_config;
begin
  select * into c from santa_config where id = 1 for update;
  if c.pass_hash is null then return json_build_object('ok', false, 'error', 'no_admin'); end if;
  if c.locked_until is not null and c.locked_until > now() then
    return json_build_object('ok', false, 'error', 'locked');
  end if;
  if p_password is not null and char_length(p_password) <= 72 and crypt(p_password, c.pass_hash) = c.pass_hash then
    update santa_config set fails = 0, locked_until = null where id = 1;
    return json_build_object('ok', true, 'token', santa_new_session());
  end if;
  if c.fails + 1 >= 5 then
    update santa_config set fails = 0, locked_until = now() + interval '15 minutes' where id = 1;
    return json_build_object('ok', false, 'error', 'locked');
  end if;
  update santa_config set fails = c.fails + 1 where id = 1;
  return json_build_object('ok', false, 'error', 'bad_password');
end $$;

create or replace function public.santa_admin_logout(p_token text) returns void
language sql security definer set search_path = public, pg_temp as $$
  delete from santa_sessions where token_hash = santa_hash(p_token);
$$;

-- ---------- fonctions publiques : gestion (jeton de session obligatoire) ----------

create or replace function public.santa_admin_state(p_token text) returns json
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform santa_auth(p_token);
  return santa_state_json();
end $$;

create or replace function public.santa_admin_add(p_token text, p_names text[]) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare n text; v_skipped text[] := '{}';
begin
  perform santa_auth(p_token);
  if (select drawn from santa_config where id = 1) then raise exception 'already_drawn'; end if;
  foreach n in array coalesce(p_names, '{}') loop
    n := btrim(regexp_replace(coalesce(n, ''), '\s+', ' ', 'g'));
    if char_length(n) < 1 or char_length(n) > 30 then raise exception 'bad_names'; end if;
    if (select count(*) from santa_members) >= 40 then raise exception 'too_many'; end if;
    insert into santa_members(name, name_key) values (n, santa_key(n)) on conflict (name_key) do nothing;
    if not found then v_skipped := v_skipped || n; end if;
  end loop;
  return json_build_object('state', santa_state_json(), 'skipped', to_json(v_skipped));
end $$;

create or replace function public.santa_admin_remove(p_token text, p_person uuid) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform santa_auth(p_token);
  if (select drawn from santa_config where id = 1) then raise exception 'already_drawn'; end if;
  delete from santa_members where id = p_person;
  return santa_state_json();
end $$;

create or replace function public.santa_admin_draw(p_token text) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform santa_auth(p_token);
  if (select count(*) from santa_members) < 3 then raise exception 'bad_names'; end if;
  perform santa_assign();
  update santa_config set drawn = true where id = 1;
  return santa_state_json();
end $$;

create or replace function public.santa_admin_unlock(p_token text, p_person uuid) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform santa_auth(p_token);
  update santa_members set opened_at = null, device_hash = null where id = p_person;
  return santa_state_json();
end $$;

-- Annule le tirage et rouvre la liste (les prénoms sont gardés).
create or replace function public.santa_admin_reset(p_token text) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform santa_auth(p_token);
  update santa_members set gives_to = null, opened_at = null, device_hash = null;
  update santa_config set drawn = false where id = 1;
  return santa_state_json();
end $$;

-- Corrige le prénom affiché. Ne touche ni au tirage ni aux enveloppes déjà ouvertes.
create or replace function public.santa_admin_rename(p_token text, p_person uuid, p_name text) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare n text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
begin
  perform santa_auth(p_token);
  if char_length(n) < 1 or char_length(n) > 30 then raise exception 'bad_name'; end if;
  if exists (select 1 from santa_members where name_key = santa_key(n) and id <> p_person) then
    raise exception 'duplicate_names';
  end if;
  update santa_members set name = n, name_key = santa_key(n) where id = p_person;
  return santa_state_json();
end $$;

-- Ajoute une personne oubliée dans un tirage déjà lancé, sans changer le tirage de ceux qui ont déjà ouvert.
-- On choisit au hasard quelqu'un qui n'a PAS encore tiré (X, qui offrait à Y) : X offre désormais
-- à la nouvelle personne, et la nouvelle personne offre à Y. Pour tous les autres, rien ne change.
create or replace function public.santa_admin_insert(p_token text, p_name text) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  n      text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_x    uuid;
  v_y    uuid;
  v_new  uuid;
begin
  perform santa_auth(p_token);
  if not (select drawn from santa_config where id = 1) then raise exception 'not_drawn'; end if;
  if char_length(n) < 1 or char_length(n) > 30 then raise exception 'bad_name'; end if;
  if exists (select 1 from santa_members where name_key = santa_key(n)) then raise exception 'duplicate_names'; end if;
  if (select count(*) from santa_members) >= 40 then raise exception 'too_many'; end if;

  select id, gives_to into v_x, v_y from santa_members
   where opened_at is null and gives_to is not null
   order by gen_random_uuid() limit 1 for update;
  if not found then raise exception 'all_opened'; end if;

  insert into santa_members(name, name_key, gives_to) values (n, santa_key(n), v_y) returning id into v_new;
  update santa_members set gives_to = v_new where id = v_x;
  return santa_state_json();
end $$;

-- ---------- droits ----------

revoke execute on function
  public.santa_hash(text), public.santa_key(text), public.santa_auth(text),
  public.santa_new_session(), public.santa_assign(), public.santa_state_json(),
  public.santa_status(), public.santa_list(), public.santa_find(text), public.santa_open(uuid, text),
  public.santa_admin_setup(text), public.santa_admin_login(text), public.santa_admin_logout(text),
  public.santa_admin_state(text), public.santa_admin_add(text, text[]), public.santa_admin_remove(text, uuid),
  public.santa_admin_draw(text), public.santa_admin_unlock(text, uuid), public.santa_admin_reset(text)
from public, anon, authenticated;

grant execute on function
  public.santa_status(), public.santa_list(), public.santa_find(text), public.santa_open(uuid, text),
  public.santa_admin_setup(text), public.santa_admin_login(text), public.santa_admin_logout(text),
  public.santa_admin_state(text), public.santa_admin_add(text, text[]), public.santa_admin_remove(text, uuid),
  public.santa_admin_draw(text), public.santa_admin_unlock(text, uuid), public.santa_admin_reset(text)
to anon, authenticated;

revoke execute on function public.santa_admin_rename(text, uuid, text) from public, anon, authenticated;
grant execute on function public.santa_admin_rename(text, uuid, text) to anon, authenticated;

revoke execute on function public.santa_admin_insert(text, text) from public, anon, authenticated;
grant execute on function public.santa_admin_insert(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
