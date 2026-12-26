// strategy: the outbox provider only stores the message (local build, demo); a real provider
// (MSG91 with DLT templates) plugs in here without touching the routes
export interface SmsProvider {
  readonly name: string;
  send(phone: string, body: string): Promise<{ status: "sent" | "failed" }>;
}

export class OutboxSmsProvider implements SmsProvider {
  readonly name = "outbox";
  async send() {
    return { status: "sent" as const };
  }
}

// indian mobile numbers only for now: 10 digits starting 6-9, optional +91
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[^\d]/g, "").replace(/^91(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}
