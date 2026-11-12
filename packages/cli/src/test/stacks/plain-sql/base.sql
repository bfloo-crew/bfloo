-- Test only: the database a pull request's base has, for the parcel delivery service that
-- diff/stack-plain-sql.integration.spec.ts reads. Written for bfloo's tests in the style of plain
-- SQL migrations (as Flyway, dbmate, golang-migrate or goose run them); it copies no project's
-- schema (as of 2026-11-12). A line marked `by hand:` is what the tool itself would not write.

-- by hand: the extension the exclusion constraint of routes needs, and a second schema
create extension if not exists btree_gist;
create schema if not exists billing;

create type parcel_status as enum ('created', 'in_transit', 'delivered', 'returned');
create type vehicle_kind as enum ('van', 'truck', 'bike');
create type scan_kind as enum ('pickup', 'depot_in', 'depot_out', 'delivery');
create type delivery_speed as enum ('standard', 'express');
create type invoice_state as enum ('draft', 'sent', 'paid');

-- by hand: a domain; the snapshot does not read domains, but a column of one must still read right
create domain postcode as varchar(12) check (value ~ '^[A-Z0-9 -]+$');

create function touch_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end
$$;

create table if not exists customers (
  id bigserial primary key,
  email text not null unique,
  full_name text not null,
  country char(2) not null default 'DE',
  loyalty_points int not null default 0,
  referred_by bigint references customers (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamp
);

create table if not exists addresses (
  id bigint generated always as identity primary key,
  customer_id bigint not null references customers (id) on delete cascade,
  line1 varchar(120) not null,
  line2 varchar(120),
  postcode postcode not null,
  floor smallint,
  constraint addresses_customer_id_line1_key unique (customer_id, line1),
  unique nulls not distinct (customer_id, line2)
);

create table if not exists depots (
  code text primary key,
  name text not null,
  region text collate "C" not null default 'north',
  opens_at time not null default '06:00',
  closes_at time not null default '20:00',
  capacity int not null default 5000 check (capacity > 0),
  constraint depots_hours_check check (opens_at < closes_at)
);

create table if not exists vehicles (
  id serial primary key,
  plate varchar(16) not null unique,
  kind vehicle_kind not null default 'van',
  depot_code text not null default 'MAIN' references depots (code)
    on update set default on delete set default,
  capacity_kg numeric(12, 2) not null,
  fuel_per_100km real,
  in_service boolean not null default false,
  last_service date
);

create table if not exists drivers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  licence char(2),
  hired_on date not null default current_date,
  max_shift interval not null default '9 hours',
  skills text[] not null default '{}',
  rest_days int[] default array[6, 7],
  profile jsonb not null default '{}'::jsonb,
  photo bytea,
  last_ip inet
);

create table if not exists routes (
  id bigserial,
  driver_id uuid references drivers (id) on update set null on delete set null,
  vehicle_id int not null,
  depot_code text not null references depots (code) on update restrict on delete restrict,
  planned_for date not null,
  planned_window tstzrange not null,
  distance_km int,
  primary key (id),
  constraint routes_vehicle_fk foreign key (vehicle_id) references vehicles (id)
    on update no action on delete no action,
  -- by hand: no two routes of a vehicle overlap in time
  constraint routes_vehicle_overlap_excl exclude using gist (
    vehicle_id with =, planned_window with &&
  )
);

create table if not exists stops (
  route_id bigint not null references routes (id) on update cascade on delete cascade,
  seq smallint not null,
  address_id bigint not null references addresses (id) match full on update cascade,
  planned_arrival timestamp,
  service_minutes int not null default 5,
  primary key (route_id, seq)
);

create table if not exists parcels (
  id bigserial primary key,
  tracking_code text collate "C" not null unique check (length(tracking_code) between 8 and 20),
  customer_id bigint not null references customers (id),
  origin_id bigint references addresses (id) on update restrict on delete restrict,
  destination_id bigint not null references addresses (id) deferrable initially immediate,
  route_id bigint,
  stop_seq smallint,
  status parcel_status not null default 'created',
  speed delivery_speed not null default 'standard',
  weight_g int not null check (weight_g > 0),
  declared_value numeric(12, 2),
  length_cm numeric(6, 1),
  width_cm numeric(6, 1),
  height_cm numeric(6, 1),
  volume_l numeric(10, 3) generated always as (length_cm * width_cm * height_cm / 1000) stored,
  fragile boolean not null default false,
  description text,
  search tsvector generated always as (to_tsvector('english', coalesce(description, ''))) stored,
  tags text[],
  created_at timestamptz not null default now(),
  eta date default current_date + 3,
  constraint parcels_route_stop_fkey foreign key (route_id, stop_seq)
    references stops (route_id, seq) match full deferrable initially deferred,
  constraint parcels_dims_check check (length_cm > 0 and width_cm > 0 and height_cm > 0)
);

-- by hand: a check and a foreign key added NOT VALID, to be validated later
alter table parcels add constraint parcels_declared_value_check
  check (declared_value >= 0) not valid;

create table if not exists scans (
  id bigserial,
  parcel_id bigint not null references parcels (id) on delete cascade,
  scanned_at timestamptz not null default now(),
  kind scan_kind not null,
  device_id uuid,
  device_ip inet,
  note text,
  primary key (id, scanned_at)
) partition by range (scanned_at);
create table if not exists scans_2026_10 partition of scans
  for values from ('2026-10-01') to ('2026-11-01');
create table if not exists scans_2026_11 partition of scans
  for values from ('2026-11-01') to ('2026-12-01');
-- by hand: a table with the columns of scans, to be attached as a partition later
create table if not exists scans_2026_09 (
  id bigint not null,
  parcel_id bigint not null,
  scanned_at timestamptz not null,
  kind scan_kind not null,
  device_id uuid,
  device_ip inet,
  note text
);

create table if not exists notifications (
  id bigint not null,
  customer_id bigint not null references customers (id) on delete cascade,
  channel text not null,
  body text not null,
  sent_at timestamptz,
  primary key (id, channel)
) partition by list (channel);
create table if not exists notifications_email partition of notifications for values in ('email');
create table if not exists notifications_other partition of notifications default;

-- by hand: a table with a quoted mixed-case name and a column named as a reserved word
create table if not exists "LabelTemplate" (
  id integer generated by default as identity primary key,
  name text not null,
  "widthMm" smallint not null default 100,
  "default" boolean not null default false,
  layout jsonb
);

create table if not exists discounts (
  code text primary key,
  percent smallint not null check (percent between 1 and 100),
  slot int not null,
  valid_until date
);

create table if not exists delivery_notes (
  id bigserial primary key,
  parcel_id bigint not null references parcels (id) on delete cascade,
  body text not null
);

create table if not exists audit_entries (
  id bigserial primary key,
  parcel_id bigint not null,
  at timestamptz not null default now(),
  action text not null
);

-- by hand: a sequence of its own, which the numbers of invoices are taken from
create sequence if not exists billing.invoice_number_seq start 1000;

create table if not exists billing.invoices (
  id serial primary key,
  number bigint not null default nextval('billing.invoice_number_seq'),
  customer_id bigint not null,
  state invoice_state not null default 'draft',
  net numeric(12, 2) not null,
  tax_rate numeric(5, 4) not null default 0.19,
  gross numeric(12, 2) generated always as (net * (1 + tax_rate)) stored,
  issued_on date not null default current_date,
  due_on date,
  constraint invoices_number_key unique (number),
  constraint invoices_due_check check (due_on is null or due_on >= issued_on)
);
alter table billing.invoices add constraint invoices_customer_id_fkey
  foreign key (customer_id) references customers (id) not valid;

create table if not exists billing.payments (
  id bigserial primary key,
  invoice_id int not null references billing.invoices (id) on update cascade on delete cascade,
  amount numeric(12, 2) not null,
  paid_at timestamp
);

-- exactly as Flyway creates its history table
create table "flyway_schema_history" (
  "installed_rank" integer not null,
  "version" varchar(50),
  "description" varchar(200) not null,
  "type" varchar(20) not null,
  "script" varchar(1000) not null,
  "checksum" integer,
  "installed_by" varchar(100) not null,
  "installed_on" timestamp not null default now(),
  "execution_time" integer not null,
  "success" boolean not null
);
alter table "flyway_schema_history" add constraint "flyway_schema_history_pk"
  primary key ("installed_rank");
create index "flyway_schema_history_s_idx" on "flyway_schema_history" ("success");

create index parcels_created_at_idx on parcels (created_at);
create index parcels_status_created_idx on parcels (status, created_at);
create index parcels_eta_idx on parcels (eta desc nulls last);
create index parcels_customer_idx on parcels (customer_id, status) include (weight_g, created_at);
create index parcels_fragile_idx on parcels (created_at) where fragile;
create index parcels_tracking_prefix_idx on parcels (tracking_code text_pattern_ops);
create index parcels_search_idx on parcels using gin (search);
create index parcels_created_brin_idx on parcels using brin (created_at);
create unique index customers_open_email_idx on customers (email) where closed_at is null;
create index customers_email_lower_idx on customers (lower(email));
create index addresses_postcode_idx on addresses (postcode) with (fillfactor = 70);
create unique index stops_route_address_idx on stops (route_id, address_id);
create index vehicles_plate_hash_idx on vehicles using hash (plate);
create index drivers_profile_idx on drivers using gin (profile);
create unique index drivers_licence_idx on drivers (licence) nulls not distinct;
create index routes_window_idx on routes using gist (planned_window);
create index "LabelTemplate_layout_idx" on "LabelTemplate" using gin (layout jsonb_path_ops);
create index scans_parcel_idx on scans (parcel_id, scanned_at desc);
create index notifications_unsent_idx on notifications (customer_id) where sent_at is null;

-- by hand: what the snapshot does not read: a view, a materialized view, a function, a trigger
-- and comments
create view open_parcels as
  select id, tracking_code, status from parcels where status <> 'delivered';
create materialized view parcels_per_day as
  select created_at::date as day, count(*) as parcels from parcels group by 1;
create function tracking_label(code text) returns text language sql immutable
  as $$ select upper(code) $$;
create trigger customers_touch before update on customers
  for each row execute function touch_updated_at();
comment on table parcels is 'One shipment from an origin to a destination';
comment on column parcels.weight_g is 'Weight in grams';
