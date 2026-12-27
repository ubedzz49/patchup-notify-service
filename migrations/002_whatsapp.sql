-- v4: WhatsApp next to SMS. A phone opts in (account holders from their profile, family members
-- from their SMS link); every message to an opted-in phone also goes out on WhatsApp
ALTER TABLE sms_outbox ADD COLUMN channel TEXT NOT NULL DEFAULT 'sms' CHECK (channel IN ('sms','whatsapp'));
CREATE TABLE whatsapp_optins (
  phone TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
