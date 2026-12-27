import Fastify from "fastify";
import type pg from "pg";
import { errorHandler, HttpError, requireAdmin, requireCaller, requireInternal } from "./http/auth.js";
import { normalizePhone, OutboxWhatsAppProvider, type SmsProvider, type WhatsAppProvider } from "./sms/provider.js";
import { internalCall } from "./http/internal-client.js";

const IDENTITY = process.env.IDENTITY_SERVICE_URL ?? "http://identity-service:4000";

export function buildApp(db: pg.Pool, sms: SmsProvider, wa: WhatsAppProvider = new OutboxWhatsAppProvider()) {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" } });
  app.setErrorHandler(errorHandler);
  app.get("/healthz", async () => ({ ok: true }));

  app.post<{ Body: { phone: string; template: string; body: string } }>(
    "/internal/sms",
    { schema: { body: { type: "object", required: ["phone", "template", "body"], properties: { phone: { type: "string" }, template: { type: "string", maxLength: 60 }, body: { type: "string", maxLength: 640 } } } } },
    async (req) => {
      requireInternal(req);
      const phone = normalizePhone(req.body.phone);
      if (!phone) throw new HttpError(400, "invalid_phone");
      const r = await sms.send(phone, req.body.body);
      const { rows } = await db.query(
        "INSERT INTO sms_outbox (phone, template, body, provider, status) VALUES ($1,$2,$3,$4,$5) RETURNING id",
        [phone, req.body.template, req.body.body, sms.name, r.status],
      );
      // the same words on WhatsApp for phones that asked for it
      let whatsapp: string | null = null;
      if ((await db.query("SELECT 1 FROM whatsapp_optins WHERE phone = $1", [phone])).rows[0]) {
        const w = await wa.send(phone, req.body.body).catch(() => ({ status: "failed" as const }));
        await db.query("INSERT INTO sms_outbox (phone, template, body, provider, status, channel) VALUES ($1,$2,$3,$4,$5,'whatsapp')", [phone, req.body.template, req.body.body, wa.name, w.status]);
        whatsapp = w.status;
      }
      return { id: rows[0].id, status: r.status, whatsapp };
    },
  );

  app.post<{ Body: { userIds: string[]; kind: string; title: string; body?: string; link?: string } }>(
    "/internal/notifications",
    { schema: { body: { type: "object", required: ["userIds", "kind", "title"], properties: { userIds: { type: "array", items: { type: "string", format: "uuid" }, maxItems: 20 }, kind: { type: "string" }, title: { type: "string", maxLength: 200 }, body: { type: "string", maxLength: 1000 }, link: { type: "string", maxLength: 300 } } } } },
    async (req) => {
      requireInternal(req);
      const { userIds, kind, title, body, link } = req.body;
      // one insert for all recipients
      await db.query(
        "INSERT INTO notifications (user_id, kind, title, body, link) SELECT u, $2, $3, $4, $5 FROM unnest($1::uuid[]) AS u",
        [userIds, kind, title, body ?? "", link ?? null],
      );
      return { ok: true };
    },
  );

  app.get("/notifications", async (req) => {
    const c = requireCaller(req);
    const [list, unread] = await Promise.all([
      db.query("SELECT id, kind, title, body, link, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30", [c.id]),
      db.query("SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL", [c.id]),
    ]);
    return { items: list.rows, unread: unread.rows[0].n };
  });

  app.post("/notifications/read-all", async (req) => {
    const c = requireCaller(req);
    await db.query("UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL", [c.id]);
    return { ok: true };
  });

  // ---- WhatsApp opt-in
  const setOptIn = (phone: string, on: boolean) =>
    on ? db.query("INSERT INTO whatsapp_optins (phone) VALUES ($1) ON CONFLICT DO NOTHING", [phone]) : db.query("DELETE FROM whatsapp_optins WHERE phone = $1", [phone]);
  const isOptedIn = async (phone: string) => !!(await db.query("SELECT 1 FROM whatsapp_optins WHERE phone = $1", [phone])).rows[0];
  const myPhone = async (id: string) => {
    const r = await internalCall<{ users: { id: string; phone: string }[] }>(IDENTITY, "/internal/users/batch", { body: { ids: [id] } });
    const phone = normalizePhone(r.users[0]?.phone ?? "");
    if (!phone) throw new HttpError(404, "no_phone");
    return phone;
  };
  app.get("/whatsapp", async (req) => {
    const c = requireCaller(req);
    return { on: await isOptedIn(await myPhone(c.id)) };
  });
  app.put<{ Body: { on: boolean } }>("/whatsapp", { schema: { body: { type: "object", required: ["on"], properties: { on: { type: "boolean" } } } } }, async (req) => {
    const c = requireCaller(req);
    const phone = await myPhone(c.id);
    await setOptIn(phone, req.body.on);
    return { on: req.body.on };
  });
  // family members without an account opt in through case-service (their SMS link proves the phone)
  app.post<{ Body: { phone: string; on?: boolean } }>("/internal/whatsapp", { schema: { body: { type: "object", required: ["phone"], properties: { phone: { type: "string" }, on: { type: "boolean" } } } } }, async (req) => {
    requireInternal(req);
    const phone = normalizePhone(req.body.phone);
    if (!phone) throw new HttpError(400, "invalid_phone");
    if (req.body.on !== undefined) await setOptIn(phone, req.body.on);
    return { on: await isOptedIn(phone) };
  });

  app.get<{ Querystring: { phone?: string } }>("/admin/sms", async (req) => {
    requireAdmin(req);
    const phone = req.query.phone ? normalizePhone(req.query.phone) : null;
    const { rows } = phone
      ? await db.query("SELECT * FROM sms_outbox WHERE phone = $1 ORDER BY created_at DESC LIMIT 100", [phone])
      : await db.query("SELECT * FROM sms_outbox ORDER BY created_at DESC LIMIT 100");
    return { items: rows };
  });

  // local build only: lets a party "read their phone" in the demo. Off unless the outbox
  // provider is in use, so it can never expose real messages
  app.get<{ Querystring: { phone: string } }>("/public/dev-sms", async (req) => {
    if (sms.name !== "outbox" || process.env.DEV_SMS_INBOX !== "true") throw new HttpError(404, "not_found");
    const phone = normalizePhone(req.query.phone ?? "");
    if (!phone) throw new HttpError(400, "invalid_phone");
    const { rows } = await db.query("SELECT id, template, body, channel, created_at FROM sms_outbox WHERE phone = $1 ORDER BY created_at DESC LIMIT 50", [phone]);
    return { items: rows };
  });

  return app;
}
