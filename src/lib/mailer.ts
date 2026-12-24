import nodemailer, { type Transporter } from "nodemailer";
import { env } from "./env";

let transporter: Transporter | null = null;

export function getMailTransporter(): Transporter | null {
  if (!env.smtpUser || !env.smtpPass) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpPort === 465,
      auth: {
        user: env.smtpUser,
        pass: env.smtpPass.replace(/\s+/g, ""),
      },
    });
  }
  return transporter;
}

export async function verifySmtpConnection(): Promise<boolean> {
  const tx = getMailTransporter();
  if (!tx) return false;
  await tx.verify();
  return true;
}

export async function sendMailSafe(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<boolean> {
  const tx = getMailTransporter();
  if (!tx) return false;
  try {
    await tx.sendMail({
      from: env.smtpFrom || env.smtpUser,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
    });
    return true;
  } catch {
    return false;
  }
}

export async function sendWelcomeEmail(to: string, name: string): Promise<void> {
  if (!to || to.endsWith("@example.com")) return;
  await sendMailSafe({
    to,
    subject: "Welcome to Krikbuzz Live",
    text: `Hi ${name},\n\nYour fan account on Krikbuzz Live is ready. Follow ball-by-ball updates, lock over predictions, and join the live match chat.\n\n— Krikbuzz Live`,
  });
}
