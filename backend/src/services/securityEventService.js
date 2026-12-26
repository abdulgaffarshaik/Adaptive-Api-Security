import oracledb from "oracledb";
import { getConnection } from "../config/db.js";
import { logger, sendToSplunkHec } from "../logging/logger.js";
import {
  sendSecurityAlertEmail,
  sendUserTargetedWarningEmail,
} from "../alerts/emailAlertService.js";
import { blockIpAddress } from "../mitigation/rateLimiter.js";
import {
  broadcastToAdmins,
  notifyUserSecurityWarning,
  notifyUserSessionTerminated,
} from "../realtime/eventStream.js";
import { applyBehaviorEvent } from "../security/behaviorEngine.js";

const ATTACK_EVENT_TYPES = new Set([
  "SQL_INJECTION_ATTEMPT",
  "XSS_ATTEMPT",
  "BOLA_ATTEMPT",
  "BRUTE_FORCE_DETECTED",
  "BFLA_PRIVILEGE_ESCALATION",
  "MASS_ASSIGNMENT_ATTEMPT",
  "RATE_LIMIT_EXCEEDED",
  "ENUMERATION_ANOMALY",
  "ERROR_BURST_ANOMALY",
]);

export const logSecurityEvent = async ({
  userId = null,
  targetUserId = null,
  eventType,
  severity = "LOW",
  requestMethod = null,
  requestPath = null,
  sourceIp = null,
  description = null,
}) => {
  const normalizedSeverity = String(severity || "LOW").toUpperCase();
  let connection;
  let insertedEventId = null;

  try {
    connection = await getConnection();
    const res = await connection.execute(
      `INSERT INTO SECURITY_EVENTS (
        USER_ID,
        EVENT_TYPE,
        SEVERITY,
        REQUEST_METHOD,
        REQUEST_PATH,
        SOURCE_IP,
        DESCRIPTION
      )
      VALUES (
        :userId,
        :eventType,
        :severity,
        :requestMethod,
        :requestPath,
        :sourceIp,
        :description
      )
      RETURNING EVENT_ID INTO :eventId`,
      {
        userId,
        eventType,
        severity: normalizedSeverity,
        requestMethod,
        requestPath,
        sourceIp,
        description,
        eventId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
      },
      { autoCommit: true }
    );
    insertedEventId = res.outBinds?.eventId?.[0] ?? null;

    // If attack was performed by an authenticated user (e.g. user105), suspend ONLY the attacker
    if (ATTACK_EVENT_TYPES.has(eventType) && userId && Number(userId) !== Number(targetUserId)) {
      const suspendRes = await connection.execute(
        `UPDATE APP_USERS
         SET ACCOUNT_STATUS = 'disabled', TOKEN_VERSION = TOKEN_VERSION + 1
         WHERE USER_ID = :userId AND LOWER(ROLE) != 'admin'`,
        { userId },
        { autoCommit: true }
      );
      if ((suspendRes.rowsAffected || 0) > 0) {
        notifyUserSessionTerminated(
          userId,
          `Your account has been suspended due to ${eventType}.`
        );
      }
    }

    // If this attack targeted a specific legitimate user (e.g. user104), email them without blocking them
    if (ATTACK_EVENT_TYPES.has(eventType) && targetUserId) {
      const targetRes = await connection.execute(
        `SELECT USERNAME, EMAIL FROM APP_USERS WHERE USER_ID = :targetUserId`,
        { targetUserId }
      );
      if (targetRes.rows.length > 0) {
        const [targetUsername, targetEmail] = targetRes.rows[0];
        sendUserTargetedWarningEmail({
          toEmail: targetEmail,
          username: targetUsername,
          attackType: eventType,
          sourceIp,
        }).catch((err) =>
          logger.error("target_user_email_error", { error: err.message })
        );

        notifyUserSecurityWarning(targetUserId, {
          eventType,
          sourceIp,
          message: `Security Notice: A ${eventType} attempt targeting your account from IP ${sourceIp || "unknown"} was blocked. Your session remains active; we recommend rotating your password.`,
        });
      }
    }
  } catch (error) {
    logger.error("security_event_db_insert_failed", {
      error: error.message,
      eventType,
    });
  } finally {
    if (connection) {
      await connection.close();
    }
  }

  // Immediately block attacker IP on any detected attack
  if (ATTACK_EVENT_TYPES.has(eventType) && sourceIp && sourceIp !== "unknown") {
    await blockIpAddress(
      sourceIp,
      `Auto-blocked on ${eventType}: ${description || "Security violation"}`,
      Number(process.env.IP_BLOCK_MINUTES || 15)
    );
  }

  const logPayload = {
    eventId: insertedEventId,
    logCategory: "SECURITY_EVENT",
    userId,
    targetUserId,
    eventType,
    severity: normalizedSeverity,
    requestMethod,
    requestPath,
    sourceIp,
    description,
    createdAt: new Date().toISOString(),
  };

  broadcastToAdmins("security_event", logPayload);
  sendToSplunkHec(logPayload);

  if (normalizedSeverity === "CRITICAL" || normalizedSeverity === "HIGH") {
    logger.error("security_event", logPayload);
    sendSecurityAlertEmail({
      eventType,
      severity: normalizedSeverity,
      sourceIp,
      requestMethod,
      requestPath,
      description,
      userId,
    }).catch((err) =>
      logger.error("alert_dispatch_error", { error: err.message })
    );
  } else {
    logger.warn("security_event", logPayload);
  }

  // Update adaptive behavioral risk score
  await applyBehaviorEvent({
    sourceIp,
    userId,
    eventType,
    logSecurityEventFn: logSecurityEvent,
  });
};
