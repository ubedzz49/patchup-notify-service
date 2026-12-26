CREATE TABLE sms_outbox (
  id BIGSERIAL PRIMARY KEY,
  phone TEXT NOT NULL,
  template TEXT NOT NULL,
  body TEXT NOT NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sent',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- the dev inbox and admin view read newest first per phone
CREATE INDEX sms_outbox_phone_idx ON sms_outbox (phone, created_at DESC);
CREATE INDEX sms_outbox_created_idx ON sms_outbox (created_at DESC);

CREATE TABLE notifications (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);
-- unread badge count
CREATE INDEX notifications_unread_idx ON notifications (user_id) WHERE read_at IS NULL;
