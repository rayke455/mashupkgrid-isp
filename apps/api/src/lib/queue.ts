import { Queue } from "bullmq";
import { env } from "@mashupkgrid/config";
import {
  QUEUE_NAMES,
  JOB_NAMES,
  type SendVerificationEmailJob,
  type SendPasswordResetEmailJob,
  type SendPaymentConfirmationEmailJob,
  type SendHotspotVoucherEmailJob,
  type DeliverWebhookEventJob,
  type SendWhatsappOtpJob,
  type SendWhatsappVoucherJob,
  type SendWhatsappTenantWelcomeJob,
  type WhatsappConnectJob,
  type WhatsappDisconnectJob,
  type WhatsappTestMessageJob,
  type SendTenantWelcomeEmailJob,
  type SendEmailOtpJob,
  type AutomationJobDefinition,
  type AutomationRunNowPayload,
  type SendInvoiceEmailJob,
  type SendCustomerMessageJob,
} from "@mashupkgrid/shared";

const connection = { url: env.REDIS_URL };

const emailQueue = new Queue(QUEUE_NAMES.email, { connection });
const webhooksQueue = new Queue(QUEUE_NAMES.webhooks, { connection });
const whatsappQueue = new Queue(QUEUE_NAMES.whatsapp, { connection });

/** Queues for the worker's scheduled jobs, opened only when a super admin asks for a run. */
const automationQueues = new Map<string, Queue>();
function automationQueue(name: string): Queue {
  let queue = automationQueues.get(name);
  if (!queue) {
    queue = new Queue(name, { connection });
    automationQueues.set(name, queue);
  }
  return queue;
}

/**
 * Runs one of the worker's scheduled jobs now, ahead of its next tick. It goes through the same
 * queue and handler as the schedule, so a manual run is exactly a scheduled one brought forward
 * — same idempotency, same run record (tagged "manual" with who asked).
 *
 * One attempt, no retries: someone is watching the page for the result, and a job that fails is
 * reported there rather than silently retried into a window nobody is looking at. The job id
 * dedupes a double-click into one run.
 */
export async function enqueueAutomationRunNow(job: AutomationJobDefinition, requestedBy: string): Promise<string> {
  const payload: AutomationRunNowPayload = { trigger: "manual", requestedBy };
  // BullMQ refuses a custom id containing ":", hence the dashes.
  const jobId = `manual-${job.name}-${Math.floor(Date.now() / 10_000)}`;
  await automationQueue(job.queue).add(job.name, payload, {
    jobId,
    attempts: 1,
    removeOnComplete: true,
    removeOnFail: 50,
  });
  return jobId;
}

export async function enqueueSendTenantWelcomeEmail(data: SendTenantWelcomeEmailJob): Promise<void> {
  await emailQueue.add(JOB_NAMES.sendTenantWelcomeEmail, data, {
    attempts: 5,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  });
}

export async function enqueueSendInvoiceEmail(data: SendInvoiceEmailJob): Promise<void> {
  await emailQueue.add(JOB_NAMES.sendInvoiceEmail, data, {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 1000,
    removeOnFail: 2000,
  });
}

/** One attempt: a message staff typed should be delivered once or reported, never retried
 *  into a customer's inbox three times. */
export async function enqueueSendCustomerMessage(data: SendCustomerMessageJob): Promise<void> {
  await emailQueue.add(JOB_NAMES.sendCustomerMessage, data, { attempts: 1, removeOnComplete: 1000, removeOnFail: 2000 });
}

async function sendViaResend(params: { to: string; subject: string; text: string; html: string }): Promise<boolean> {
  if (!env.RESEND_API_KEY) return false;
  const from = env.RESEND_FROM || env.SMTP_FROM || "MashupHost <noreply@mashuphost.tech>";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [params.to], subject: params.subject, html: params.html, text: params.text }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error(`[email] Direct Resend send failed (${res.status}): ${body}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[email] Direct Resend request error:", err);
    return false;
  }
}

export async function enqueueSendEmailOtp(data: SendEmailOtpJob): Promise<void> {
  const sent = await sendViaResend({
    to: data.email,
    subject: `Your MashupHost Verification Code: ${data.code}`,
    text: `Your verification code is: ${data.code}\n\nThis code will expire in 10 minutes.\nDo not share this code with anyone.\n\n— MashupHost`,
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 24px; color: #1e293b; background-color: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0;"><h3 style="color: #4f46e5; margin-top: 0;">MashupHost Verification Code</h3><p style="font-size: 14px; color: #475569;">Use the following 6-digit verification code to continue:</p><div style="text-align: center; margin: 24px 0; background-color: #f1f5f9; padding: 18px; border-radius: 8px;"><span style="font-size: 32px; font-weight: 700; letter-spacing: 6px; font-family: monospace; color: #0f172a;">${data.code}</span></div><p style="font-size: 13px; color: #64748b;">This code expires in 10 minutes. If you did not request it, you can ignore this email.</p></div>`,
  });
  if (sent) return;
  await emailQueue.add(JOB_NAMES.sendEmailOtp, data, {
    attempts: 3,
    backoff: { type: "exponential", delay: 3000 },
    removeOnComplete: 1000,
    removeOnFail: 2000,
  });
}

export async function enqueueSendVerificationEmail(data: SendVerificationEmailJob): Promise<void> {
  const verifyUrl = `${env.APP_WEB_URL}/verify-email?token=${encodeURIComponent(data.verificationToken)}`;
  const sent = await sendViaResend({
    to: data.email,
    subject: "Verify your MashupHost account",
    text: `Welcome to MashupHost!\n\nVerify your account by opening this link:\n${verifyUrl}\n\nThis link expires in 24 hours.`,
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 24px auto; padding: 28px; color: #1e293b; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0;"><h2 style="color: #0f172a; margin-top: 0;">Confirm your email address</h2><p style="font-size: 14px; color: #475569;">Welcome to MashupHost! Click below to confirm <strong>${data.email}</strong>:</p><div style="text-align: center; margin: 24px 0;"><a href="${verifyUrl}" style="background: #4f46e5; color: #ffffff; padding: 12px 28px; font-size: 14px; font-weight: 600; text-decoration: none; border-radius: 8px; display: inline-block;">Verify Email Address</a></div><p style="font-size: 12px; color: #64748b;">Or copy this link: <a href="${verifyUrl}" style="color: #4f46e5;">${verifyUrl}</a></p></div>`,
  });
  if (sent) return;
  await emailQueue.add(JOB_NAMES.sendVerificationEmail, data, {
    attempts: 5,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  });
}

export async function enqueueSendPasswordResetEmail(data: SendPasswordResetEmailJob): Promise<void> {
  const resetUrl = `${env.APP_WEB_URL}/reset-password?token=${encodeURIComponent(data.resetToken)}`;
  const sent = await sendViaResend({
    to: data.email,
    subject: "Reset your MashupHost password",
    text: `Reset your MashupHost password by opening this link:\n${resetUrl}\n\nThis link expires in 1 hour.`,
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 24px auto; padding: 28px; color: #1e293b; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0;"><h2 style="color: #0f172a; margin-top: 0;">Reset your password</h2><p style="font-size: 14px; color: #475569;">We received a password reset request for <strong>${data.email}</strong>:</p><div style="text-align: center; margin: 24px 0;"><a href="${resetUrl}" style="background: #4f46e5; color: #ffffff; padding: 12px 28px; font-size: 14px; font-weight: 600; text-decoration: none; border-radius: 8px; display: inline-block;">Reset Password</a></div><p style="font-size: 12px; color: #64748b;">This link expires in 1 hour. Or copy: <a href="${resetUrl}" style="color: #4f46e5;">${resetUrl}</a></p></div>`,
  });
  if (sent) return;
  await emailQueue.add(JOB_NAMES.sendPasswordResetEmail, data, {
    attempts: 5,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  });
}

export async function enqueueSendPaymentConfirmationEmail(data: SendPaymentConfirmationEmailJob): Promise<void> {
  await emailQueue.add(JOB_NAMES.sendPaymentConfirmationEmail, data, {
    attempts: 5,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  });
}

/**
 * Emails a hotspot voucher. Jobs with the same `dedupeKey` send once while the finished job is
 * kept (a week): the M-Pesa callback and the portal's status poll both see a purchase complete,
 * and a customer tapping "Email me this code" repeatedly should not flood an inbox.
 */
export async function enqueueSendHotspotVoucherEmail(data: SendHotspotVoucherEmailJob, dedupeKey?: string): Promise<void> {
  await emailQueue.add(JOB_NAMES.sendHotspotVoucherEmail, data, {
    ...(dedupeKey ? { jobId: `voucher-email-${dedupeKey}`.replace(/[^\w@.-]/g, "_") } : {}),
    attempts: 5,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: { age: 7 * 24 * 3600 },
    removeOnFail: 5000,
  });
}

export async function enqueueDeliverWebhookEvent(data: DeliverWebhookEventJob): Promise<void> {
  await webhooksQueue.add(JOB_NAMES.deliverWebhookEvent, data, {
    attempts: 4,
    backoff: { type: "exponential", delay: 3000 },
    removeOnComplete: 1000,
    removeOnFail: 2000,
  });
}

/** Pairing is interactive — someone is watching the dashboard for a QR right now — so this runs
 *  once and fails fast rather than retrying into a window nobody is still watching. */
export async function enqueueWhatsappConnect(data: WhatsappConnectJob): Promise<void> {
  await whatsappQueue.add(JOB_NAMES.whatsappConnect, data, {
    attempts: 1,
    removeOnComplete: 100,
    removeOnFail: 100,
  });
}

export async function enqueueWhatsappDisconnect(data: WhatsappDisconnectJob): Promise<void> {
  await whatsappQueue.add(JOB_NAMES.whatsappDisconnect, data, {
    attempts: 2,
    removeOnComplete: 100,
    removeOnFail: 100,
  });
}

/** Retries harder than the OTP job below: unlike a 10-minute code, a voucher a customer has
 *  already paid for stays valid, so it's always worth continuing to try to deliver it. */
export async function enqueueSendWhatsappVoucher(data: SendWhatsappVoucherJob): Promise<void> {
  await whatsappQueue.add(JOB_NAMES.sendWhatsappVoucher, data, {
    attempts: 6,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  });
}

export async function enqueueSendWhatsappTenantWelcome(data: SendWhatsappTenantWelcomeJob): Promise<void> {
  await whatsappQueue.add(JOB_NAMES.sendWhatsappTenantWelcome, data, {
    attempts: 6,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  });
}

export async function enqueueSendWhatsappOtp(data: SendWhatsappOtpJob): Promise<void> {
  // Fewer/faster retries than the email jobs above — the code is only valid for 10 minutes
  // (whatsapp-otp.ts's CODE_TTL_SECONDS), so retrying for the email jobs' usual ~2.5 minutes of
  // backoff is fine, but there's no point retrying a stale code delivery well past its own expiry.
  await whatsappQueue.add(JOB_NAMES.sendWhatsappOtp, data, {
    attempts: 3,
    backoff: { type: "exponential", delay: 3000 },
    removeOnComplete: 1000,
    removeOnFail: 2000,
  });
}

export async function enqueueWhatsappTestMessage(data: WhatsappTestMessageJob): Promise<void> {
  await whatsappQueue.add(JOB_NAMES.whatsappTestMessage, data, {
    attempts: 1,
    removeOnComplete: 100,
    removeOnFail: 100,
  });
}
