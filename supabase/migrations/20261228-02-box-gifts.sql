-- 20261228-02-box-gifts.sql
-- The gift-a-box path (Serg, approved 2026-12-28, "perfect, seamless"):
-- a signed-in family buys a one-time box set for ANOTHER family's child.
-- The buying family never sees the recipient's address; nothing ships
-- without the receiving parent's green light on the claim page.
--
-- box_gifts       — the buyer's own record: who it is for (child name +
--                   parent email), what was paid, and a STATUS the buyer
--                   may watch. No address ever lands on this table.
-- box_gift_ship   — the address the parent gives on the claim page.
--                   NO client policies at all: service role only, so no
--                   signed-in account (buyer included) can read it.
-- claim_box_gift  — the parent's green light, keyed by an unguessable
--                   token from her email link. Writes the address and
--                   flips the status in one statement.
-- box_gift_by_token — what the claim page may know before the parent
--                   confirms: the child's first name and the buying
--                   family's name. Nothing else crosses.

create table public.box_gifts (
  id              uuid primary key default gen_random_uuid(),
  buyer_profile   uuid not null references public.profiles (id) on delete cascade,
  child_first     text not null,
  child_last      text not null,
  parent_email    text not null,
  amount_cents    integer not null,
  status          text not null default 'pending_payment'
                  check (status in ('pending_payment','awaiting_address','address_confirmed','shipped','refunded','payment_failed')),
  claim_token     uuid not null default gen_random_uuid(),
  stripe_session_id text,
  stripe_payment_intent text,
  created_at      timestamptz not null default now(),
  paid_at         timestamptz,
  confirmed_at    timestamptz,
  shipped_at      timestamptz
);
create index box_gifts_buyer_idx on public.box_gifts (buyer_profile, created_at desc);
create unique index box_gifts_token_idx on public.box_gifts (claim_token);

create table public.box_gift_ship (
  gift_id     uuid primary key references public.box_gifts (id) on delete cascade,
  ship_name   text not null,
  address     jsonb not null,
  created_at  timestamptz not null default now()
);

alter table public.box_gifts enable row level security;
alter table public.box_gift_ship enable row level security;

-- The buyer reads her own gift rows (status, names — never an address:
-- there is no address column here to read).
create policy box_gifts_buyer_read on public.box_gifts
  for select to authenticated
  using (buyer_profile = auth.uid());

-- box_gift_ship: no policies — service role only, by design.

create or replace function public.box_gift_by_token(p_token uuid)
returns table (child_first text, buyer_family text, status text)
language sql security definer set search_path = public as $$
  select g.child_first,
         coalesce(
           case when p.display_name is null or position(' ' in p.display_name) = 0
                then p.display_name
                else split_part(p.display_name, ' ', -1) end,
           'A friend') || ' family',
         g.status
  from public.box_gifts g
  join public.profiles p on p.id = g.buyer_profile
  where g.claim_token = p_token;
$$;

create or replace function public.claim_box_gift(p_token uuid, p_name text, p_address jsonb)
returns table (child_first text, buyer_family text)
language plpgsql security definer set search_path = public as $$
declare
  g public.box_gifts;
begin
  select * into g from public.box_gifts where claim_token = p_token;
  if not found then
    raise exception 'gift not found';
  end if;
  if g.status <> 'awaiting_address' then
    raise exception 'this gift is not waiting for an address (status: %)', g.status;
  end if;
  if p_address is null or coalesce(p_address->>'address1','') = '' or coalesce(p_address->>'city','') = '' then
    raise exception 'a full address is needed to ship the books';
  end if;
  insert into public.box_gift_ship (gift_id, ship_name, address)
  values (g.id, p_name, p_address)
  on conflict (gift_id) do update set ship_name = excluded.ship_name, address = excluded.address;
  update public.box_gifts
     set status = 'address_confirmed', confirmed_at = now()
   where id = g.id;
  return query
    select g.child_first,
           coalesce(
             case when p.display_name is null or position(' ' in p.display_name) = 0
                  then p.display_name
                  else split_part(p.display_name, ' ', -1) end,
             'A friend') || ' family'
    from public.profiles p where p.id = g.buyer_profile;
end;
$$;

revoke all on function public.box_gift_by_token(uuid) from public;
revoke all on function public.claim_box_gift(uuid, text, jsonb) from public;
grant execute on function public.box_gift_by_token(uuid) to anon, authenticated;
grant execute on function public.claim_box_gift(uuid, text, jsonb) to anon, authenticated;
