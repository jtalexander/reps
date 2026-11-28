/**
 * Sending email. One provider (Resend) behind one function, so swapping it
 * later touches this file only. Until RESEND_API_KEY and EMAIL_FROM are set
 * on the host, nothing is sent and callers are told so.
 */
import "server-only";

export interface Email {
  to: string;
  subject: string;
  text: string;
}
export type SendResult = { sent: true } | { sent: false; reason: "not_configured" | "failed"; detail?: string };

export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

export async function sendEmail(email: Email): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) return { sent: false, reason: "not_configured" };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ from, to: [email.to], subject: email.subject, text: email.text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return { sent: false, reason: "failed", detail: `${res.status}` };
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: "failed", detail: err instanceof Error ? err.message : String(err) };
  }
}
