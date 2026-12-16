-- All money is stored as whole pesewas (GHS 1.00 = 100) so totals never suffer rounding errors.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;

CREATE TABLE admin_roles (
  id          serial PRIMARY KEY,
  name        text NOT NULL UNIQUE,
  label       text NOT NULL,
  permissions text[] NOT NULL DEFAULT '{}'
);

INSERT INTO admin_roles (name, label, permissions) VALUES
 ('owner',     'Owner',             ARRAY['*']),
 ('manager',   'Shop manager',      ARRAY['dashboard.read','products.read','products.write','inventory.read','inventory.write','orders.read','orders.write','payments.read','payments.write','customers.read','promotions.read','promotions.write','reports.read','content.read','content.write','settings.read']),
 ('fulfilment','Orders and stock',  ARRAY['dashboard.read','products.read','inventory.read','inventory.write','orders.read','orders.write','customers.read']),
 ('editor',    'Content editor',    ARRAY['products.read','products.write','content.read','content.write']);

CREATE TABLE admin_users (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role_id              int NOT NULL REFERENCES admin_roles(id),
  full_name            text NOT NULL,
  email                text NOT NULL,
  password_hash        text NOT NULL,
  must_change_password boolean NOT NULL DEFAULT false,
  is_active            boolean NOT NULL DEFAULT true,
  failed_logins        int NOT NULL DEFAULT 0,
  locked_until         timestamptz,
  last_login_at        timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX admin_users_email_key ON admin_users (lower(email));

CREATE TABLE customers (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name         text NOT NULL,
  email             text,
  phone             text,
  whatsapp          text,
  password_hash     text,              -- NULL for guests
  email_verified_at timestamptz,
  address           text,
  region            text,
  city              text,
  failed_logins     int NOT NULL DEFAULT 0,
  locked_until      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (email IS NOT NULL OR phone IS NOT NULL)
);
-- One registered account per email. Guest rows may repeat an email.
CREATE UNIQUE INDEX customers_registered_email_key ON customers (lower(email)) WHERE password_hash IS NOT NULL;
CREATE INDEX customers_email_idx ON customers (lower(email));
CREATE INDEX customers_phone_idx ON customers (phone);

CREATE TABLE sessions (
  token_hash  text PRIMARY KEY,
  customer_id uuid REFERENCES customers(id) ON DELETE CASCADE,
  admin_id    uuid REFERENCES admin_users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(customer_id, admin_id) = 1)
);
CREATE INDEX sessions_expiry_idx ON sessions (expires_at);

CREATE TABLE one_time_tokens (
  token_hash  text PRIMARY KEY,
  purpose     text NOT NULL CHECK (purpose IN ('reset_password','verify_email')),
  customer_id uuid REFERENCES customers(id) ON DELETE CASCADE,
  admin_id    uuid REFERENCES admin_users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(customer_id, admin_id) = 1)
);

CREATE TABLE categories (
  id          serial PRIMARY KEY,
  name        text NOT NULL UNIQUE,
  slug        text NOT NULL UNIQUE,
  description text NOT NULL DEFAULT '',
  icon        text NOT NULL DEFAULT 'leaf',
  sort_order  int NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true
);

CREATE TABLE products (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku                 text NOT NULL UNIQUE,
  name                text NOT NULL,
  slug                text NOT NULL UNIQUE,
  short_description   text NOT NULL DEFAULT '',
  description         text NOT NULL DEFAULT '',
  price_pesewas       int CHECK (price_pesewas > 0),          -- NULL = price on request, cannot be bought online
  old_price_pesewas   int CHECK (old_price_pesewas > 0),
  pack_size           text NOT NULL DEFAULT '',
  form                text NOT NULL DEFAULT 'capsule',
  ingredients         text[] NOT NULL DEFAULT '{}',
  specifications      jsonb NOT NULL DEFAULT '{}',
  usage_directions    text NOT NULL DEFAULT '',
  cautions            text NOT NULL DEFAULT '',
  manufacturer        text NOT NULL DEFAULT '',
  registration_number text NOT NULL DEFAULT '',
  is_published        boolean NOT NULL DEFAULT false,
  is_featured         boolean NOT NULL DEFAULT false,
  is_bestseller       boolean NOT NULL DEFAULT false,
  is_new_arrival      boolean NOT NULL DEFAULT false,
  admin_notes         text NOT NULL DEFAULT '',               -- never sent to the public API
  source_image_url    text NOT NULL DEFAULT '',
  deleted_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (old_price_pesewas IS NULL OR price_pesewas IS NULL OR old_price_pesewas > price_pesewas)
);
CREATE INDEX products_public_idx ON products (is_published, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX products_search_idx ON products USING gin (to_tsvector('simple', name || ' ' || short_description));

CREATE TABLE product_categories (
  product_id  uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  category_id int  NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  is_primary  boolean NOT NULL DEFAULT false,
  PRIMARY KEY (product_id, category_id)
);
CREATE INDEX product_categories_category_idx ON product_categories (category_id);
CREATE UNIQUE INDEX product_categories_one_primary ON product_categories (product_id) WHERE is_primary;

CREATE TABLE product_images (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  url        text NOT NULL,
  public_id  text,                      -- Cloudinary id, used when the image is deleted
  alt        text NOT NULL DEFAULT '',
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX product_images_product_idx ON product_images (product_id, sort_order);

CREATE TABLE inventory (
  product_id          uuid PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  on_hand             int NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  reserved            int NOT NULL DEFAULT 0 CHECK (reserved >= 0),   -- held by unpaid orders
  low_stock_threshold int NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (reserved <= on_hand)                                          -- the database itself refuses to oversell
);

CREATE TABLE delivery_zones (
  id              serial PRIMARY KEY,
  name            text NOT NULL,
  kind            text NOT NULL DEFAULT 'delivery' CHECK (kind IN ('delivery','pickup')),
  regions         text[] NOT NULL DEFAULT '{}',
  fee_pesewas     int CHECK (fee_pesewas >= 0),       -- NULL = fee confirmed with the customer after ordering
  free_over_pesewas int CHECK (free_over_pesewas > 0),
  eta             text NOT NULL DEFAULT '',
  instructions    text NOT NULL DEFAULT '',
  is_active       boolean NOT NULL DEFAULT true,
  sort_order      int NOT NULL DEFAULT 0
);

CREATE TABLE discounts (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                 text NOT NULL,
  description          text NOT NULL DEFAULT '',
  kind                 text NOT NULL CHECK (kind IN ('percent','fixed','free_delivery')),
  percent              int CHECK (percent BETWEEN 1 AND 100),
  amount_pesewas       int CHECK (amount_pesewas > 0),
  min_subtotal_pesewas int NOT NULL DEFAULT 0 CHECK (min_subtotal_pesewas >= 0),
  max_uses             int CHECK (max_uses > 0),
  max_uses_per_customer int CHECK (max_uses_per_customer > 0),
  starts_at            timestamptz,
  ends_at              timestamptz,
  is_active            boolean NOT NULL DEFAULT true,
  created_at           timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'percent') = (percent IS NOT NULL)),
  CHECK ((kind = 'fixed') = (amount_pesewas IS NOT NULL))
);
CREATE UNIQUE INDEX discounts_code_key ON discounts (upper(code));

CREATE TABLE orders (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference           text NOT NULL UNIQUE,
  access_token_hash   text NOT NULL,                 -- lets a guest reopen their own order
  idempotency_key     text UNIQUE,                   -- a double-click can never create two orders
  customer_id         uuid REFERENCES customers(id) ON DELETE SET NULL,
  customer_name       text NOT NULL,
  customer_phone      text NOT NULL,
  customer_whatsapp   text NOT NULL DEFAULT '',
  customer_email      text NOT NULL DEFAULT '',
  delivery_zone_id    int REFERENCES delivery_zones(id) ON DELETE SET NULL,
  delivery_kind       text NOT NULL CHECK (delivery_kind IN ('delivery','pickup')),
  delivery_name       text NOT NULL,
  delivery_address    text NOT NULL DEFAULT '',
  region              text NOT NULL DEFAULT '',
  city                text NOT NULL DEFAULT '',
  delivery_notes      text NOT NULL DEFAULT '',
  subtotal_pesewas    int NOT NULL CHECK (subtotal_pesewas >= 0),
  discount_pesewas    int NOT NULL DEFAULT 0 CHECK (discount_pesewas >= 0),
  delivery_pesewas    int CHECK (delivery_pesewas >= 0),  -- NULL = still to be confirmed
  total_pesewas       int NOT NULL CHECK (total_pesewas >= 0),
  currency            text NOT NULL DEFAULT 'GHS' CHECK (currency = 'GHS'),
  discount_code       text,
  payment_method      text NOT NULL CHECK (payment_method IN ('paystack','hubtel','whatsapp','momo','bank_transfer','cod')),
  status              text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PAID','FAILED','ABANDONED','CANCELLED','REFUNDED')),
  fulfilment_status   text NOT NULL DEFAULT 'unfulfilled' CHECK (fulfilment_status IN ('unfulfilled','processing','ready_for_pickup','dispatched','delivered','returned')),
  stock_state         text NOT NULL DEFAULT 'reserved' CHECK (stock_state IN ('reserved','committed','released')),
  needs_attention     text,                          -- plain-language reason an administrator must look at this order
  admin_notes         text NOT NULL DEFAULT '',
  expires_at          timestamptz,                   -- when an unpaid order gives its stock back
  paid_at             timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX orders_status_idx ON orders (status, created_at DESC);
CREATE INDEX orders_created_idx ON orders (created_at DESC);
CREATE INDEX orders_customer_idx ON orders (customer_id);
CREATE INDEX orders_paid_idx ON orders (paid_at) WHERE paid_at IS NOT NULL;
CREATE INDEX orders_expiry_idx ON orders (expires_at) WHERE status = 'PENDING' AND stock_state = 'reserved';

CREATE TABLE order_items (
  id                 bigserial PRIMARY KEY,
  order_id           uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id         uuid REFERENCES products(id) ON DELETE SET NULL,
  product_name       text NOT NULL,                  -- copied so old invoices never change
  sku                text NOT NULL,
  unit_price_pesewas int NOT NULL CHECK (unit_price_pesewas > 0),
  quantity           int NOT NULL CHECK (quantity > 0),
  line_total_pesewas int NOT NULL GENERATED ALWAYS AS (unit_price_pesewas * quantity) STORED
);
CREATE INDEX order_items_order_idx ON order_items (order_id);
CREATE INDEX order_items_product_idx ON order_items (product_id);

CREATE TABLE order_events (
  id         bigserial PRIMARY KEY,
  order_id   uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  message    text NOT NULL,
  is_public  boolean NOT NULL DEFAULT false,         -- public events appear on the customer's tracking page
  admin_id   uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_events_order_idx ON order_events (order_id, created_at);

CREATE TABLE inventory_movements (
  id            bigserial PRIMARY KEY,
  product_id    uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('opening','restock','sale','return','correction','damaged')),
  quantity      int NOT NULL CHECK (quantity <> 0),
  balance_after int NOT NULL,
  order_id      uuid REFERENCES orders(id) ON DELETE SET NULL,
  admin_id      uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  note          text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventory_movements_product_idx ON inventory_movements (product_id, created_at DESC);

CREATE TABLE payments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id         uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  provider         text NOT NULL,
  mode             text NOT NULL CHECK (mode IN ('test','live','manual')),
  reference        text NOT NULL UNIQUE,
  amount_pesewas   int NOT NULL CHECK (amount_pesewas > 0),
  currency         text NOT NULL DEFAULT 'GHS',
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','successful','failed','abandoned','mismatch','refunded')),
  channel          text,
  provider_id      text,
  checkout_url     text,
  failure_reason   text,
  paid_at          timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_order_idx ON payments (order_id);
CREATE INDEX payments_status_idx ON payments (status, created_at DESC);

CREATE TABLE payment_webhooks (
  id           bigserial PRIMARY KEY,
  provider     text NOT NULL,
  event_key    text NOT NULL,                        -- same event delivered twice = same key
  event        text NOT NULL,
  reference    text,
  payload      jsonb NOT NULL,
  attempts     int NOT NULL DEFAULT 1,
  processed_at timestamptz,
  error        text,
  received_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, event_key)
);

CREATE TABLE discount_usage (
  id             bigserial PRIMARY KEY,
  discount_id    uuid NOT NULL REFERENCES discounts(id) ON DELETE CASCADE,
  order_id       uuid NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  customer_phone text NOT NULL,
  amount_pesewas int NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX discount_usage_discount_idx ON discount_usage (discount_id, customer_phone);

CREATE TABLE product_reviews (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  rating      int NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body        text NOT NULL,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, customer_id)
);
CREATE INDEX product_reviews_status_idx ON product_reviews (status, created_at DESC);

CREATE TABLE wishlists (
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  product_id  uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (customer_id, product_id)
);

CREATE TABLE website_settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  is_public  boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notifications (
  id         bigserial PRIMARY KEY,
  kind       text NOT NULL,
  recipient  text NOT NULL,
  subject    text NOT NULL,
  body       text NOT NULL,
  status     text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','not_configured')),
  attempts   int NOT NULL DEFAULT 0,
  next_try_at timestamptz NOT NULL DEFAULT now(),
  error      text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at    timestamptz
);
CREATE INDEX notifications_queue_idx ON notifications (next_try_at) WHERE status = 'queued';

CREATE TABLE admin_alerts (
  id         bigserial PRIMARY KEY,
  kind       text NOT NULL,
  message    text NOT NULL,
  link       text NOT NULL DEFAULT '',
  read_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE contact_messages (
  id         bigserial PRIMARY KEY,
  full_name  text NOT NULL,
  email      text NOT NULL DEFAULT '',
  phone      text NOT NULL DEFAULT '',
  subject    text NOT NULL DEFAULT '',
  message    text NOT NULL,
  handled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE newsletter_subscribers (
  email             text PRIMARY KEY,
  unsubscribe_token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(18),'hex'),
  unsubscribed_at   timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id         bigserial PRIMARY KEY,
  admin_id   uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  action     text NOT NULL,
  target     text NOT NULL DEFAULT '',
  details    jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_created_idx ON audit_log (created_at DESC);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['admin_users','customers','products','inventory','orders','payments'] LOOP
    EXECUTE format('CREATE TRIGGER %I_touch BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t, t);
  END LOOP;
END $$;
