/**
 * One table for the search of the admin. The database fills it by itself, so that no feature can
 * forget to.
 */
export const search = `
create extension if not exists pg_trgm;

create table search_entry (
  kind text not null check (kind in ('ORDER', 'CUSTOMER', 'PRODUCT')),
  entity_id text not null,
  label text not null,
  words text not null,
  at timestamptz not null,
  primary key (kind, entity_id)
);
create index on search_entry using gin (words gin_trgm_ops);
create index on search_entry (kind, at desc);

create function search_put(kind text, id text, label text, words text, at timestamptz)
returns void language sql as $$
  insert into search_entry values (kind, id, label, lower(words), at)
  on conflict (kind, entity_id) do update set label = excluded.label, words = excluded.words
$$;

create function search_forget() returns trigger language plpgsql as $$
begin
  delete from search_entry where kind = tg_argv[0] and entity_id = old.id;
  return null;
end $$;

create function search_order() returns trigger language plpgsql as $$
declare o record;
begin
  if new.kind <> 'SHIPPING' then return null; end if;
  select * into o from "order" where id = new.order_id;
  perform search_put('ORDER', o.id, '#' || o.number || ' ' || new.first_name || ' ' || new.last_name,
    concat_ws(' ', '#' || o.number, o.email, new.first_name, new.last_name, new.company), o.created_at);
  return null;
end $$;
create trigger order_address_search after insert or update on order_address
  for each row execute function search_order();
create trigger order_search_forget after delete on "order"
  for each row execute function search_forget('ORDER');

create function search_customer() returns trigger language plpgsql as $$
begin
  if new.deleted_at is not null then
    delete from search_entry where kind = 'CUSTOMER' and entity_id = new.id;
  else
    perform search_put('CUSTOMER', new.id,
      coalesce(nullif(concat_ws(' ', new.first_name, new.last_name), ''), new.email),
      concat_ws(' ', new.email, new.first_name, new.last_name, new.phone), new.created_at);
  end if;
  return null;
end $$;
create trigger customer_search after insert or update of email, first_name, last_name, phone, deleted_at
  on customer for each row execute function search_customer();
create trigger customer_search_forget after delete on customer
  for each row execute function search_forget('CUSTOMER');

create function search_product(id_given text) returns void language plpgsql as $$
declare
  p record;
  texts record;
  skus text;
begin
  select * into p from product where id = id_given and deleted_at is null;
  if not found then
    delete from search_entry where kind = 'PRODUCT' and entity_id = id_given;
    return;
  end if;
  select min(title) as label, string_agg(title, ' ') as titles into texts
    from product_text where product_id = id_given;
  select string_agg(sku, ' ') into skus from variant where product_id = id_given and deleted_at is null;
  perform search_put('PRODUCT', p.id, coalesce(texts.label, p.handle),
    concat_ws(' ', p.handle, texts.titles, skus), p.created_at);
end $$;

create function search_product_part() returns trigger language plpgsql as $$
begin
  perform search_product(coalesce(new.product_id, old.product_id));
  return null;
end $$;
create trigger product_text_search after insert or update of title or delete on product_text
  for each row execute function search_product_part();
create trigger variant_search after insert or update of sku, deleted_at or delete on variant
  for each row execute function search_product_part();

create function search_product_row() returns trigger language plpgsql as $$
begin
  perform search_product(new.id);
  return null;
end $$;
create trigger product_search after update of handle, deleted_at on product
  for each row execute function search_product_row();
create trigger product_search_forget after delete on product
  for each row execute function search_forget('PRODUCT');
`;
