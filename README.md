# Patch Up notify-service

SMS and in-app notifications. SMS go through a provider strategy; locally that is an outbox table, readable as a test phone at `/dev/sms` when `DEV_SMS_INBOX=true`. Every other service sends through `/internal/sms` and `/internal/notifications`, best effort, so a failed SMS never undoes a case action.

| Route | Who |
|---|---|
| `GET /notifications`, `POST /notifications/read-all` | signed in |
| `GET /admin/sms` | admin |
| `GET /public/dev-sms?phone=` | local build only |
| `/internal/sms`, `/internal/notifications` | services |

## Run

Part of the local stack (see `local-dev`). On its own:

```
npm ci
npm run build && npm test
DATABASE_URL=... DB_SCHEMA=notify npm start
```

Migrations in `migrations/` run on start.
