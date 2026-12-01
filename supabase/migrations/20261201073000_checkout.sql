begin;

alter table coop_private.products add column barcode text unique
  check (barcode is null or barcode ~ '^[A-Z0-9-]{1,64}$');

create table coop_private.checkouts (
  id uuid primary key,
  actor_id uuid not null,
  lines jsonb not null,
  sold_at timestamptz not null
);
alter table coop_private.checkouts enable row level security;
revoke all on coop_private.checkouts from public, anon, authenticated;

alter table coop_private.ledger add column checkout_id uuid
  references coop_private.checkouts(id);
alter table coop_private.ledger add column sold_at timestamptz;
create index ledger_checkout_id on coop_private.ledger(checkout_id);

create function public.coop_checkout(p_id uuid, p_lines jsonb, p_sold_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_actor text;
  v_existing coop_private.checkouts%rowtype;
  v_line record;
  v_product coop_private.products%rowtype;
begin
  select display_name into v_actor from coop_private.accounts
    where user_id = v_uid and role = 'staff';
  if not found then
    raise exception 'Staff permission required' using errcode = '42501';
  end if;
  if p_id is null or p_sold_at is null or not isfinite(p_sold_at)
     or p_sold_at > clock_timestamp() + interval '10 minutes'
     or jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'Invalid checkout' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 100 or
     (select count(distinct product) from jsonb_to_recordset(p_lines) as l(product uuid))
       <> jsonb_array_length(p_lines) then
    raise exception 'Invalid checkout lines' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  select * into v_existing from coop_private.checkouts where id = p_id;
  if found then
    if v_existing.actor_id = v_uid and v_existing.lines = p_lines
       and v_existing.sold_at = p_sold_at then
      return p_id;
    end if;
    raise exception 'Duplicate transaction reference' using errcode = '23505';
  end if;

  insert into coop_private.checkouts (id, actor_id, lines, sold_at)
    values (p_id, v_uid, p_lines, p_sold_at);
  for v_line in select * from jsonb_to_recordset(p_lines)
    as l(product uuid, qty integer, price integer) order by product
  loop
    if v_line.qty is null or v_line.qty not between 1 and 1000000 or v_line.price is null then
      raise exception 'Invalid sale quantity or price' using errcode = '22023';
    end if;
    select * into v_product from coop_private.products where id = v_line.product for update;
    if not found then
      raise exception 'Unknown product' using errcode = '22023';
    end if;
    if v_product.price <> v_line.price then
      raise exception 'Price changed after checkout' using errcode = 'P0002';
    end if;
    if v_product.on_hand < v_line.qty then
      raise exception 'Insufficient stock' using errcode = '23514';
    end if;
    update coop_private.products set on_hand = on_hand - v_line.qty where id = v_line.product;
    insert into coop_private.ledger
      (id, kind, product, qty, amount, actor_id, actor, checkout_id, sold_at)
    values
      (gen_random_uuid(), 'sale', v_line.product, -v_line.qty, v_line.qty::bigint * v_product.price,
       v_uid, v_actor, p_id, p_sold_at);
  end loop;
  return p_id;
end;
$$;

revoke all on function public.coop_checkout(uuid,jsonb,timestamptz) from public, anon, authenticated;
grant execute on function public.coop_checkout(uuid,jsonb,timestamptz) to authenticated;

create function public.coop_set_barcode(p_product uuid, p_barcode text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_barcode text := nullif(upper(btrim(p_barcode)), '');
begin
  if not exists (select 1 from coop_private.accounts where user_id = auth.uid() and role = 'exco') then
    raise exception 'EXCO permission required' using errcode = '42501';
  end if;
  if v_barcode is not null and v_barcode !~ '^[A-Z0-9-]{1,64}$' then
    raise exception 'Invalid barcode' using errcode = '22023';
  end if;
  update coop_private.products set barcode = v_barcode where id = p_product;
  if not found then
    raise exception 'Unknown product' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.coop_set_barcode(uuid,text) from public, anon, authenticated;
grant execute on function public.coop_set_barcode(uuid,text) to authenticated;
commit;
