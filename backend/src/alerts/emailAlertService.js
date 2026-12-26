import nodemailer from "nodemailer";
import { getConnection } from "../config/db.js";
import { logger } from "../logging/logger.js";
import { notifyUserNewMail } from "../realtime/eventStream.js";

const recentEmailLogs = [];

const createTransporter = () => {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    return null;
  }
  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 587),
    secure: Number(SMTP_PORT) === 465,
    connectionTimeout: 6000,
    greetingTimeout: 6000,
    socketTimeout: 8000,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
  });
};

const sendViaHttpsWebhook = async ({ to, subject, text }) => {
  const webhookUrl = process.env.EMAIL_WEBHOOK_URL?.trim();
  if (!webhookUrl) return false;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ to, subject, text }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Webhook HTTP ${res.status}`);
    }
    return true;
  } finally {
    clearTimeout(timeout);
  }
};

const sendViaBrevo = async ({ to, subject, text }) => {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  if (!apiKey) return false;

  const senderEmail = process.env.SMTP_USER || "security@algoforge.io";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-key": apiKey,
      },
      body: JSON.stringify({
        sender: { name: "AlgoForge Security", email: senderEmail },
        to: [{ email: to }],
        subject,
        textContent: text,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(`Brevo HTTP ${res.status}: ${errBody}`);
    }
    return true;
  } finally {
    clearTimeout(timeout);
  }
};

export const dispatchEmail = async ({
  to,
  sender = "security@algoforge.io",
  subject,
  text,
  category,
  recipientUserId = null,
  forceSmtp = false,
}) => {
  let resolvedUserId = recipientUserId;
  let mailId = null;
  let connection;

  try {
    connection = await getConnection();
    if (!resolvedUserId && to) {
      const uRes = await connection.execute(
        `SELECT USER_ID FROM APP_USERS WHERE LOWER(EMAIL) = LOWER($1)`,
        [to]
      );
      if (uRes.rows.length > 0) {
        resolvedUserId = uRes.rows[0][0];
      }
    }

    const insRes = await connection.execute(
      `INSERT INTO COMPANY_EMAILS (
         RECIPIENT_USER_ID, RECIPIENT_EMAIL, SENDER_EMAIL, CATEGORY, SUBJECT, BODY
       )
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING MAIL_ID`,
      [
        resolvedUserId,
        to,
        sender,
        category,
        subject.slice(0, 255),
        text.slice(0, 2000),
      ]
    );
    mailId = insRes.rows[0]?.[0] ?? null;
  } catch (err) {
    logger.error("company_email_db_failed", { error: err.message });
  } finally {
    if (connection) await connection.close();
  }

  const record = {
    id: mailId || recentEmailLogs.length + 1,
    mailId,
    timestamp: new Date().toISOString(),
    category,
    sender,
    to,
    subject,
    body: text,
    preview: text.slice(0, 200),
    isRead: false,
    deliveredViaSmtp: false,
  };

  if (resolvedUserId) {
    notifyUserNewMail(resolvedUserId, record);
  }

  const isBulkAdminAlert = category === "ADMIN_ALERT" || category === "SPLUNK_SIEM_ALERT";
  const allowSmtp =
    forceSmtp || !isBulkAdminAlert || process.env.SMTP_SEND_ADMIN_ALERTS === "true";

  if (allowSmtp) {
    try {
      if (await sendViaHttpsWebhook({ to, subject, text })) {
        record.deliveredViaSmtp = true;
      } else if (await sendViaBrevo({ to, subject, text })) {
        record.deliveredViaSmtp = true;
      } else {
        const transporter = createTransporter();
        if (transporter) {
          await transporter.sendMail({
            from: process.env.SMTP_FROM || process.env.SMTP_USER,
            to,
            subject,
            text,
          });
          record.deliveredViaSmtp = true;
        }
      }

      if (record.deliveredViaSmtp) {
        logger.info("email_alert_sent", { logCategory: "EMAIL_ALERT", ...record });
      } else {
        logger.info("company_mail_delivered", { logCategory: "EMAIL_ALERT", ...record });
      }
    } catch (err) {
      logger.error("email_alert_failed", {
        logCategory: "EMAIL_ALERT",
        to,
        subject,
        error: err.message,
      });
    }
  } else {
    logger.info("company_mail_delivered", {
      logCategory: "EMAIL_ALERT",
      ...record,
    });
  }

  recentEmailLogs.unshift(record);
  if (recentEmailLogs.length > 50) recentEmailLogs.pop();
  return record;
};

export const getRecentEmailLogs = () => recentEmailLogs;

export const sendSecurityAlertEmail = async ({
  eventType,
  severity,
  sourceIp,
  requestMethod,
  requestPath,
  description,
  userId,
  forceSmtp = false,
}) => {
  const adminEmail = process.env.ADMIN_ALERT_EMAIL || "admin@security.local";
  const subject = `[${severity}] AlgoForge SOC Alert: ${eventType}`;
  const text = [
    `Security Alert Detected`,
    `-----------------------`,
    `Event Type : ${eventType}`,
    `Severity   : ${severity}`,
    `Source IP  : ${sourceIp || "unknown"}`,
    `User ID    : ${userId ?? "anonymous"}`,
    `Endpoint   : ${requestMethod || "-"} ${requestPath || "-"}`,
    `Details    : ${description || "-"}`,
    `Timestamp  : ${new Date().toISOString()}`,
    ``,
    `Please review the incident in the Admin Security Console or Splunk SIEM.`,
  ].join("\n");

  return dispatchEmail({
    to: adminEmail,
    sender: "soc-monitor@algoforge.io",
    subject,
    text,
    category: "ADMIN_ALERT",
    forceSmtp,
  });
};

export const sendUserIncidentPasswordResetEmail = async ({
  toEmail,
  username,
  attackType,
  temporaryPassword,
}) => {
  const subject = `Urgent Security Notice: Temporary Password Reset for ${username}`;
  const text = [
    `Hello ${username},`,
    ``,
    `Our security monitoring team detected a "${attackType}" attack attempt targeting your account.`,
    `To protect your account, we have taken the following immediate actions:`,
    `1. Terminated all active sessions for your account.`,
    `2. Temporarily changed your password.`,
    ``,
    `Temporary Password: ${temporaryPassword}`,
    ``,
    `Please log in using this temporary password and immediately set a new strong password (minimum 12 characters with uppercase, lowercase, number, and symbol).`,
    ``,
    `- AlgoForge Security Team`,
  ].join("\n");

  return dispatchEmail({
    to: toEmail,
    sender: "security@algoforge.io",
    subject,
    text,
    category: "USER_INCIDENT_RESET",
  });
};

export const sendUserTargetedWarningEmail = async ({
  toEmail,
  username,
  attackType,
  sourceIp,
}) => {
  const subject = `Security Warning: Your account (${username}) was targeted`;
  const text = [
    `Hello ${username},`,
    ``,
    `AlgoForge Security Monitor detected a "${attackType}" attempt targeting your account from IP ${sourceIp || "unknown"}.`,
    `Immediate protective action taken:`,
    `- The attacker has been blocked and contained.`,
    `- Your active workspace session remains uninterrupted.`,
    ``,
    `Recommended action:`,
    `- Rotate your password to a new strong password from your Profile tab whenever convenient.`,
    ``,
    `- AlgoForge Security Team`,
  ].join("\n");

  return dispatchEmail({
    to: toEmail,
    sender: "security@algoforge.io",
    subject,
    text,
    category: "USER_ATTACK_WARNING",
  });
};

export const sendForgotPasswordEmail = async ({ toEmail, username, resetCode }) => {
  const subject = `AlgoForge 2FA Verification Code for ${username}`;
  const text = [
    `Hello ${username},`,
    ``,
    `You requested a password change for your AlgoForge account.`,
    `Your 6-digit verification code is: ${resetCode}`,
    ``,
    `This code expires in 10 minutes. If you did not request this, please ignore this message.`,
    `- AlgoForge Security Team`,
  ].join("\n");

  return dispatchEmail({
    to: toEmail,
    sender: "auth@algoforge.io",
    subject,
    text,
    category: "FORGOT_PASSWORD_OTP",
  });
};
