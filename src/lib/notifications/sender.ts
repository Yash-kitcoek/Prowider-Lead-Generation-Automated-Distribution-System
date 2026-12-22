import "server-only";
import { log } from "../log";

export type Notification = {
  /** Outbox id: stable across retries, so the mail provider can drop repeats. */
  idempotencyKey: string;
  to: string;
  subject: string;
  text: string;
};

export interface NotificationSender {
  readonly mode: "simulated" | "resend";
  send(notification: Notification): Promise<void>;
}

const simulatedSender: NotificationSender = {
  mode: "simulated",
  async send({ idempotencyKey }) {
    log("info", "notification.simulated_send", { outboxId: idempotencyKey });
  },
};

function resendSender(apiKey: string, from: string): NotificationSender {
  return {
    mode: "resend",
    async send({ idempotencyKey, to, subject, text }) {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({ from, to, subject, text }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`Email provider returned HTTP ${response.status}`);
    },
  };
}

export function getSender(): NotificationSender {
  const { RESEND_API_KEY, EMAIL_FROM } = process.env;
  return RESEND_API_KEY && EMAIL_FROM ? resendSender(RESEND_API_KEY, EMAIL_FROM) : simulatedSender;
}
