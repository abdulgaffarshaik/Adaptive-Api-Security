import jwt from "jsonwebtoken";
import { getConnection } from "../config/db.js";
import { getClientIp } from "../logging/logger.js";
import { logSecurityEvent } from "../services/securityEventService.js";

const WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS || 60_000);
const MAX_REQUESTS = Number(process.env.RATE_LIMIT_MAX || 60);
const BLOCK_MINUTES = Number(process.env.IP_BLOCK_MINUTES || 15);

// In-memory sliding window map: ip -> number[] (timestamps)
const requestBuckets = new Map();

export const resetRateLimitForIp = (ip) => {
  requestBuckets.delete(ip);
};

export const blockIpAddress = async (ipAddress, reason, minutes = BLOCK_MINUTES) => {
  let connection;
  try {
    connection = await getConnection();
    await connection.execute(
      `MERGE INTO BLOCKED_IPS b
       USING (SELECT :ip AS IP_ADDRESS FROM DUAL) src
       ON (b.IP_ADDRESS = src.IP_ADDRESS)
       WHEN MATCHED THEN
         UPDATE SET REASON = :reason,
                    BLOCKED_UNTIL = CURRENT_TIMESTAMP + NUMTODSINTERVAL(:mins, 'MINUTE')
       WHEN NOT MATCHED THEN
         INSERT (IP_ADDRESS, REASON, BLOCKED_UNTIL)
         VALUES (:ip, :reason, CURRENT_TIMESTAMP + NUMTODSINTERVAL(:mins, 'MINUTE'))`,
      { ip: ipAddress, reason, mins: minutes },
      { autoCommit: true }
    );
  } catch (err) {
    console.error("Failed to persist blocked IP:", err.message);
  } finally {
    if (connection) await connection.close();
  }
};

const isIpBlockedInDb = async (ipAddress) => {
  let connection;
  try {
    connection = await getConnection();
    const result = await connection.execute(
      `SELECT REASON, BLOCKED_UNTIL
       FROM BLOCKED_IPS
       WHERE IP_ADDRESS = :ip
         AND (BLOCKED_UNTIL IS NULL OR BLOCKED_UNTIL > CURRENT_TIMESTAMP)`,
      { ip: ipAddress }
    );
    if (result.rows.length > 0) {
      return { blocked: true, reason: result.rows[0][0], blockedUntil: result.rows[0][1] };
    }
    return { blocked: false };
  } catch (err) {
    console.error("IP block check error:", err.message);
    return { blocked: false };
  } finally {
    if (connection) await connection.close();
  }
};

const isAdminLoginAttempt = async (req) => {
  if (req.path !== "/api/auth/login" || req.method !== "POST") return false;
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  if (!email) return false;
  let connection;
  try {
    connection = await getConnection();
    const res = await connection.execute(
      `SELECT ROLE FROM APP_USERS WHERE EMAIL = :email`,
      { email }
    );
    return res.rows.length > 0 && String(res.rows[0][0]).toLowerCase() === "admin";
  } catch {
    return false;
  } finally {
    if (connection) await connection.close();
  }
};

const isInnocentActiveUserRequest = async (req) => {
  const authHeader = req.headers.authorization;
  const queryToken = typeof req.query?.token === "string" ? req.query.token : null;
  const token =
    authHeader && authHeader.startsWith("Bearer ")
      ? authHeader.split(" ")[1]
      : queryToken;

  if (!token || !process.env.JWT_SECRET) return false;
  let connection;
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, {
      issuer: "adaptive-api-security",
      audience: "adaptive-api-client",
    });
    connection = await getConnection();
    const res = await connection.execute(
      `SELECT ACCOUNT_STATUS, TOKEN_VERSION FROM APP_USERS WHERE USER_ID = :userId`,
      { userId: decoded.userId }
    );
    if (res.rows.length === 0) return false;
    const [status, tokenVer] = res.rows[0];
    return (
      String(status).toLowerCase() === "active" &&
      Number(decoded.tokenVersion ?? 1) === Number(tokenVer)
    );
  } catch {
    return false;
  } finally {
    if (connection) await connection.close();
  }
};

const canBypassForBruteForceRecovery = async (req, sourceIp, dbReason) => {
  if (
    req.method !== "POST" ||
    (req.path !== "/api/auth/forgot-password" && req.path !== "/api/auth/reset-password")
  ) {
    return false;
  }
  const reasonLower = String(dbReason || "").toLowerCase();
  if (reasonLower.includes("brute-force") || reasonLower.includes("brute_force")) {
    return true;
  }
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  if (!email) return false;

  let connection;
  try {
    connection = await getConnection();
    const userRes = await connection.execute(
      `SELECT ACCOUNT_STATUS FROM APP_USERS WHERE LOWER(EMAIL) = LOWER(:email)`,
      { email }
    );
    if (userRes.rows.length === 0 || String(userRes.rows[0][0]).toLowerCase() !== "locked") {
      return false;
    }
    const evRes = await connection.execute(
      `SELECT EVENT_TYPE, DESCRIPTION
       FROM SECURITY_EVENTS
       WHERE SOURCE_IP = :ip
         AND EVENT_TYPE NOT IN ('SPLUNK_WEBHOOK_MITIGATION', 'HTTP_REQUEST')
       ORDER BY EVENT_ID DESC
       FETCH FIRST 1 ROWS ONLY`,
      { ip: sourceIp }
    );
    if (evRes.rows.length === 0) return false;
    const [lastType, lastDesc] = evRes.rows[0];
    const typeUpper = String(lastType || "").toUpperCase();
    const descLower = String(lastDesc || "").toLowerCase();
    return (
      typeUpper === "BRUTE_FORCE_DETECTED" ||
      typeUpper === "LOCKED_ACCOUNT_LOGIN_ATTEMPT" ||
      typeUpper === "FAILED_LOGIN" ||
      (typeUpper === "ADAPTIVE_RISK_BLOCK" && descLower.includes("brute_force"))
    );
  } catch {
    return false;
  } finally {
    if (connection) await connection.close();
  }
};

export const ipBlockAndRateLimitMiddleware = async (req, res, next) => {
  const sourceIp = getClientIp(req);

  // Skip health check, admin routes, Splunk integrations, and admin login
  if (
    req.path === "/api/health" ||
    req.path.startsWith("/api/admin") ||
    req.path.startsWith("/api/integrations") ||
    (await isAdminLoginAttempt(req))
  ) {
    return next();
  }

  const dbStatus = await isIpBlockedInDb(sourceIp);
  if (dbStatus.blocked) {
    // Allow brute-force-locked legitimate users to self-recover via 2FA OTP reset
    if (await canBypassForBruteForceRecovery(req, sourceIp, dbStatus.reason)) {
      // Fall through to sliding-window rate limiter (still rate-limited)
    } else if (await isInnocentActiveUserRequest(req)) {
      // Do not disrupt legitimate active users sharing a NAT/localhost IP with an attacker
      return next();
    } else {
      return res.status(403).json({
        success: false,
        code: "IP_BLOCKED",
        message: `Access denied. Your IP (${sourceIp}) is temporarily blocked: ${dbStatus.reason}`,
      });
    }
  }

  const now = Date.now();
  const timestamps = (requestBuckets.get(sourceIp) || []).filter(
    (ts) => now - ts < WINDOW_MS
  );
  timestamps.push(now);
  requestBuckets.set(sourceIp, timestamps);

  if (timestamps.length > MAX_REQUESTS) {
    const reason = `Rate limit exceeded (${timestamps.length} requests in ${WINDOW_MS / 1000}s)`;
    await blockIpAddress(sourceIp, reason, BLOCK_MINUTES);
    await logSecurityEvent({
      userId: req.user?.userId || null,
      eventType: "RATE_LIMIT_EXCEEDED",
      severity: "HIGH",
      requestMethod: req.method,
      requestPath: req.originalUrl,
      sourceIp,
      description: `${reason}. IP automatically blocked for ${BLOCK_MINUTES} minutes.`,
    });

    return res.status(429).json({
      success: false,
      code: "RATE_LIMIT_EXCEEDED",
      message: "Too many requests. Your IP has been temporarily blocked.",
    });
  }

  next();
};
