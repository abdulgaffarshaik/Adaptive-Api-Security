import crypto from "crypto";
import bcrypt from "bcrypt";
import { getConnection } from "../config/db.js";
import { getClientIp } from "../logging/logger.js";
import { resetRateLimitForIp } from "../mitigation/rateLimiter.js";
import { resetIpBehaviorRisk } from "../security/behaviorEngine.js";
import { notifyUserSessionTerminated } from "../realtime/eventStream.js";
import { logSecurityEvent } from "../services/securityEventService.js";
import {
  getRecentEmailLogs,
  sendSecurityAlertEmail,
  sendUserIncidentPasswordResetEmail,
} from "../alerts/emailAlertService.js";

const generateTempPassword = () => {
  const token = crypto.randomBytes(6).toString("hex");
  return `Tmp#${token}9A!`;
};

const logAuditAction = async (connection, { adminUserId, targetUserId, actionType, details }) => {
  await connection.execute(
    `INSERT INTO SECURITY_AUDIT_LOGS (ADMIN_USER_ID, TARGET_USER_ID, ACTION_TYPE, DETAILS)
     VALUES (:adminUserId, :targetUserId, :actionType, :details)`,
    { adminUserId, targetUserId, actionType, details },
    { autoCommit: true }
  );
};

export const getSecurityOverview = async (req, res) => {
  let connection;
  try {
    connection = await getConnection();

    const [eventsRes, byTypeRes, bySevRes, topIpsRes, blockedIpsRes, lockedRes, auditRes, behaviorRes] =
      await Promise.all([
        connection.execute(
          `SELECT e.EVENT_ID, e.USER_ID, u.USERNAME, e.EVENT_TYPE, e.SEVERITY,
                  e.REQUEST_METHOD, e.REQUEST_PATH, e.SOURCE_IP, e.DESCRIPTION, e.CREATED_AT
           FROM SECURITY_EVENTS e
           LEFT JOIN APP_USERS u ON u.USER_ID = e.USER_ID
           ORDER BY e.CREATED_AT DESC
           FETCH FIRST 50 ROWS ONLY`
        ),
        connection.execute(
          `SELECT EVENT_TYPE, COUNT(*) AS CNT
           FROM SECURITY_EVENTS
           GROUP BY EVENT_TYPE
           ORDER BY CNT DESC`
        ),
        connection.execute(
          `SELECT SEVERITY, COUNT(*) AS CNT
           FROM SECURITY_EVENTS
           GROUP BY SEVERITY`
        ),
        connection.execute(
          `SELECT SOURCE_IP, COUNT(*) AS CNT
           FROM SECURITY_EVENTS
           WHERE SOURCE_IP IS NOT NULL AND SEVERITY IN ('HIGH', 'CRITICAL', 'MEDIUM')
           GROUP BY SOURCE_IP
           ORDER BY CNT DESC
           FETCH FIRST 10 ROWS ONLY`
        ),
        connection.execute(
          `SELECT BLOCK_ID, IP_ADDRESS, REASON, BLOCKED_UNTIL, CREATED_AT
           FROM BLOCKED_IPS
           WHERE BLOCKED_UNTIL IS NULL OR BLOCKED_UNTIL > CURRENT_TIMESTAMP
           ORDER BY CREATED_AT DESC`
        ),
        connection.execute(
          `SELECT COUNT(*) FROM APP_USERS WHERE LOWER(ACCOUNT_STATUS) = 'locked'`
        ),
        connection.execute(
          `SELECT a.AUDIT_ID, a.ACTION_TYPE, a.DETAILS, a.CREATED_AT,
                  adm.USERNAME AS ADMIN_NAME, tgt.USERNAME AS TARGET_NAME
           FROM SECURITY_AUDIT_LOGS a
           LEFT JOIN APP_USERS adm ON adm.USER_ID = a.ADMIN_USER_ID
           LEFT JOIN APP_USERS tgt ON tgt.USER_ID = a.TARGET_USER_ID
           ORDER BY a.CREATED_AT DESC
           FETCH FIRST 25 ROWS ONLY`
        ),
        connection.execute(
          `SELECT PROFILE_KEY, ENTITY_TYPE, RISK_SCORE, TOTAL_REQUESTS, ANOMALY_COUNT, LAST_EVENT_TYPE, UPDATED_AT
           FROM BEHAVIOR_PROFILES
           ORDER BY RISK_SCORE DESC, UPDATED_AT DESC
           FETCH FIRST 20 ROWS ONLY`
        ),
      ]);

    const events = eventsRes.rows.map((r) => ({
      eventId: r[0],
      userId: r[1],
      username: r[2],
      eventType: r[3],
      severity: r[4],
      requestMethod: r[5],
      requestPath: r[6],
      sourceIp: r[7],
      description: r[8],
      createdAt: r[9],
    }));

    const eventsByType = byTypeRes.rows.map((r) => ({ eventType: r[0], count: r[1] }));
    const eventsBySeverity = Object.fromEntries(bySevRes.rows.map((r) => [r[0], r[1]]));
    const topAttackingIps = topIpsRes.rows.map((r) => ({ sourceIp: r[0], count: r[1] }));
    const blockedIps = blockedIpsRes.rows.map((r) => ({
      blockId: r[0],
      ipAddress: r[1],
      reason: r[2],
      blockedUntil: r[3],
      createdAt: r[4],
    }));
    const auditLogs = auditRes.rows.map((r) => ({
      auditId: r[0],
      actionType: r[1],
      details: r[2],
      createdAt: r[3],
      adminName: r[4],
      targetName: r[5],
    }));

    const behaviorProfiles = behaviorRes.rows.map((r) => ({
      profileKey: r[0],
      entityType: r[1],
      riskScore: r[2],
      totalRequests: r[3],
      anomalyCount: r[4],
      lastEventType: r[5],
      updatedAt: r[6],
    }));

    const totalEvents = Object.values(eventsBySeverity).reduce((acc, n) => acc + Number(n), 0);

    return res.status(200).json({
      success: true,
      summary: {
        totalEvents,
        criticalCount: eventsBySeverity.CRITICAL || 0,
        highCount: eventsBySeverity.HIGH || 0,
        mediumCount: eventsBySeverity.MEDIUM || 0,
        lowCount: eventsBySeverity.LOW || 0,
        blockedIpsCount: blockedIps.length,
        lockedAccountsCount: lockedRes.rows[0][0] || 0,
      },
      eventsByType,
      topAttackingIps,
      events,
      blockedIps,
      auditLogs,
      behaviorProfiles,
      recentEmails: getRecentEmailLogs(),
    });
  } catch (err) {
    console.error("Admin overview error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to load security overview." });
  } finally {
    if (connection) await connection.close();
  }
};

export const listManagedUsers = async (req, res) => {
  let connection;
  try {
    connection = await getConnection();
    const result = await connection.execute(
      `SELECT USER_ID, USERNAME, EMAIL, ROLE, ACCOUNT_STATUS,
              FAILED_LOGIN_ATTEMPTS, LOCKED_UNTIL, TOKEN_VERSION, MUST_CHANGE_PASSWORD, CREATED_AT
       FROM APP_USERS
       ORDER BY USER_ID`
    );

    const users = result.rows.map((r) => ({
      userId: r[0],
      username: r[1],
      email: r[2],
      role: r[3],
      accountStatus: r[4],
      failedLoginAttempts: r[5],
      lockedUntil: r[6],
      tokenVersion: r[7],
      mustChangePassword: Number(r[8]) === 1,
      createdAt: r[9],
    }));

    return res.status(200).json({ success: true, users });
  } catch (err) {
    console.error("List users error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to list users." });
  } finally {
    if (connection) await connection.close();
  }
};

export const incidentResetUserPassword = async (req, res) => {
  let connection;
  try {
    const targetUserId = Number(req.params.userId);
    const attackType = String(req.body?.attackType || "Brute-Force / Suspicious Activity");
    const temporaryPassword =
      typeof req.body?.temporaryPassword === "string" && req.body.temporaryPassword.length >= 12
        ? req.body.temporaryPassword
        : generateTempPassword();

    connection = await getConnection();
    const userRes = await connection.execute(
      `SELECT USERNAME, EMAIL, TOKEN_VERSION FROM APP_USERS WHERE USER_ID = :userId`,
      { userId: targetUserId }
    );

    if (userRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Target user not found." });
    }

    const [username, email, tokenVersion] = userRes.rows[0];
    const tempHash = await bcrypt.hash(temporaryPassword, 12);
    const nextTokenVersion = Number(tokenVersion) + 1;

    await connection.execute(
      `UPDATE APP_USERS
       SET PASSWORD_HASH = :tempHash,
           MUST_CHANGE_PASSWORD = 1,
           TOKEN_VERSION = :nextTokenVersion,
           ACCOUNT_STATUS = 'active',
           FAILED_LOGIN_ATTEMPTS = 0,
           LOCKED_UNTIL = NULL
       WHERE USER_ID = :userId`,
      { tempHash, nextTokenVersion, userId: targetUserId },
      { autoCommit: true }
    );

    await logAuditAction(connection, {
      adminUserId: req.user.userId,
      targetUserId,
      actionType: "INCIDENT_TEMP_PASSWORD_RESET",
      details: `Terminated active sessions (tokenVersion -> ${nextTokenVersion}) and issued temporary password due to ${attackType}.`,
    });

    await logSecurityEvent({
      userId: targetUserId,
      eventType: "ADMIN_SESSION_TERMINATED_AND_RESET",
      severity: "HIGH",
      requestMethod: req.method,
      requestPath: req.originalUrl,
      sourceIp: getClientIp(req),
      description: `Admin ${req.user.username} terminated active sessions and set temporary password for ${username} (${attackType}).`,
    });

    notifyUserSessionTerminated(
      targetUserId,
      `Security Alert: Your session was terminated because a "${attackType}" attack targeted your account. Check your email for your temporary password.`
    );

    const emailResult = await sendUserIncidentPasswordResetEmail({
      toEmail: email,
      username,
      attackType,
      temporaryPassword,
    });

    return res.status(200).json({
      success: true,
      message: `Active sessions terminated and temporary password issued for ${username}.`,
      temporaryPassword,
      emailNotification: emailResult,
    });
  } catch (err) {
    console.error("Incident password reset error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to reset user password." });
  } finally {
    if (connection) await connection.close();
  }
};

export const unlockUserAccount = async (req, res) => {
  let connection;
  try {
    const targetUserId = Number(req.params.userId);
    connection = await getConnection();
    await connection.execute(
      `UPDATE APP_USERS
       SET ACCOUNT_STATUS = 'active', FAILED_LOGIN_ATTEMPTS = 0, LOCKED_UNTIL = NULL
       WHERE USER_ID = :userId`,
      { userId: targetUserId },
      { autoCommit: true }
    );

    await logAuditAction(connection, {
      adminUserId: req.user.userId,
      targetUserId,
      actionType: "ACCOUNT_UNLOCKED",
      details: `Admin ${req.user.username} unlocked user ID ${targetUserId}.`,
    });

    return res.status(200).json({ success: true, message: "User account unlocked." });
  } catch (err) {
    console.error("Unlock user error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to unlock user." });
  } finally {
    if (connection) await connection.close();
  }
};

export const suspendUserAccount = async (req, res) => {
  let connection;
  try {
    const targetUserId = Number(req.params.userId);
    if (targetUserId === Number(req.user.userId)) {
      return res.status(400).json({ success: false, message: "Cannot suspend your own admin account." });
    }

    connection = await getConnection();
    await connection.execute(
      `UPDATE APP_USERS
       SET ACCOUNT_STATUS = 'disabled', TOKEN_VERSION = TOKEN_VERSION + 1
       WHERE USER_ID = :userId`,
      { userId: targetUserId },
      { autoCommit: true }
    );

    await logAuditAction(connection, {
      adminUserId: req.user.userId,
      targetUserId,
      actionType: "ACCOUNT_SUSPENDED",
      details: `Admin ${req.user.username} suspended user ID ${targetUserId} and terminated active sessions.`,
    });

    notifyUserSessionTerminated(
      targetUserId,
      "Your account has been suspended by a security administrator."
    );

    return res.status(200).json({ success: true, message: "User account suspended and sessions terminated." });
  } catch (err) {
    console.error("Suspend user error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to suspend user." });
  } finally {
    if (connection) await connection.close();
  }
};

export const unblockIpAddress = async (req, res) => {
  let connection;
  try {
    const ip = decodeURIComponent(req.params.ip);
    connection = await getConnection();
    await connection.execute(
      `DELETE FROM BLOCKED_IPS WHERE IP_ADDRESS = :ip`,
      { ip },
      { autoCommit: true }
    );
    resetRateLimitForIp(ip);
    await resetIpBehaviorRisk(ip);

    await logAuditAction(connection, {
      adminUserId: req.user.userId,
      targetUserId: null,
      actionType: "IP_UNBLOCKED",
      details: `Admin ${req.user.username} unblocked IP ${ip}.`,
    });

    return res.status(200).json({ success: true, message: `IP ${ip} unblocked.` });
  } catch (err) {
    console.error("Unblock IP error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to unblock IP." });
  } finally {
    if (connection) await connection.close();
  }
};

export const sendTestAlertEmail = async (req, res) => {
  const targetEmail = req.body?.to || process.env.ADMIN_ALERT_EMAIL || "admin@security.local";
  const result = await sendSecurityAlertEmail({
    eventType: "SMTP_TEST_ALERT",
    severity: "HIGH",
    sourceIp: getClientIp(req),
    requestMethod: "POST",
    requestPath: "/api/admin/test-email",
    description: `Manual SMTP verification triggered by admin ${req.user.username} to ${targetEmail}.`,
    userId: req.user.userId,
    forceSmtp: true,
  });

  return res.status(200).json({
    success: true,
    message: result.deliveredViaSmtp
      ? `Test email delivered via SMTP to ${result.to}.`
      : "SMTP is not configured in backend/.env yet; alert was simulated in logs.",
    emailRecord: result,
  });
};
