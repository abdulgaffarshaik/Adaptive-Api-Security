import { getConnection } from "../config/db.js";
import { broadcastToAdmins } from "../realtime/eventStream.js";
import { blockIpAddress } from "../mitigation/rateLimiter.js";

const RISK_BLOCK_THRESHOLD = Number(process.env.ADAPTIVE_RISK_BLOCK_THRESHOLD || 80);
const WINDOW_MS = 30_000;

const EVENT_WEIGHTS = {
  SQL_INJECTION_ATTEMPT: 45,
  BRUTE_FORCE_DETECTED: 50,
  XSS_ATTEMPT: 35,
  RATE_LIMIT_EXCEEDED: 35,
  BFLA_PRIVILEGE_ESCALATION: 35,
  MASS_ASSIGNMENT_ATTEMPT: 30,
  BOLA_ATTEMPT: 25,
  ENUMERATION_ANOMALY: 25,
  ERROR_BURST_ANOMALY: 20,
  LOCKED_ACCOUNT_LOGIN_ATTEMPT: 20,
  FAILED_LOGIN: 12,
};

// In-memory sliding behavioral state per key ("ip:<ip>" or "user:<id>")
const stateMap = new Map();

const getOrInitState = (key, entityType) => {
  if (!stateMap.has(key)) {
    stateMap.set(key, {
      key,
      entityType,
      riskScore: 0,
      totalRequests: 0,
      anomalyCount: 0,
      lastEventType: null,
      recentErrors: [],
      recentEndpoints: [], // { ts, path }
      blockedTriggered: false,
    });
  }
  return stateMap.get(key);
};

const persistBehaviorProfile = async (state) => {
  let connection;
  try {
    connection = await getConnection();
    await connection.execute(
      `MERGE INTO BEHAVIOR_PROFILES b
       USING (SELECT :profileKey AS PROFILE_KEY FROM DUAL) src
       ON (b.PROFILE_KEY = src.PROFILE_KEY)
       WHEN MATCHED THEN
         UPDATE SET RISK_SCORE = :riskScore,
                    TOTAL_REQUESTS = :totalRequests,
                    ANOMALY_COUNT = :anomalyCount,
                    LAST_EVENT_TYPE = :lastEventType,
                    UPDATED_AT = CURRENT_TIMESTAMP
       WHEN NOT MATCHED THEN
         INSERT (PROFILE_KEY, ENTITY_TYPE, RISK_SCORE, TOTAL_REQUESTS, ANOMALY_COUNT, LAST_EVENT_TYPE)
         VALUES (:profileKey, :entityType, :riskScore, :totalRequests, :anomalyCount, :lastEventType)`,
      {
        profileKey: state.key,
        entityType: state.entityType,
        riskScore: state.riskScore,
        totalRequests: state.totalRequests,
        anomalyCount: state.anomalyCount,
        lastEventType: state.lastEventType,
      },
      { autoCommit: true }
    );
  } catch (err) {
    console.error("Failed to persist behavior profile:", err.message);
  } finally {
    if (connection) await connection.close();
  }
};

export const applyBehaviorEvent = async ({ sourceIp, userId, eventType, logSecurityEventFn }) => {
  const weight = EVENT_WEIGHTS[eventType] || 0;
  if (weight === 0) return;

  const targets = [];
  if (sourceIp && sourceIp !== "unknown") {
    targets.push(getOrInitState(`ip:${sourceIp}`, "IP"));
  }
  if (userId) {
    targets.push(getOrInitState(`user:${userId}`, "USER"));
  }

  for (const state of targets) {
    state.riskScore = Math.min(100, state.riskScore + weight);
    state.anomalyCount += 1;
    state.lastEventType = eventType;

    await persistBehaviorProfile(state);
    broadcastToAdmins("risk_update", {
      profileKey: state.key,
      entityType: state.entityType,
      riskScore: state.riskScore,
      anomalyCount: state.anomalyCount,
      lastEventType: state.lastEventType,
      updatedAt: new Date().toISOString(),
    });

    if (
      state.entityType === "IP" &&
      state.riskScore >= RISK_BLOCK_THRESHOLD &&
      !state.blockedTriggered
    ) {
      state.blockedTriggered = true;
      const reason = `Adaptive behavioral risk score reached ${state.riskScore}/100 (last: ${eventType})`;
      await blockIpAddress(sourceIp, reason, 15);
      if (logSecurityEventFn) {
        await logSecurityEventFn({
          userId: userId || null,
          eventType: "ADAPTIVE_RISK_BLOCK",
          severity: "CRITICAL",
          requestMethod: "SYSTEM",
          requestPath: "/behavior-engine",
          sourceIp,
          description: reason,
        });
      }
    }
  }
};

export const observeHttpBehavior = async ({
  sourceIp,
  userId,
  path,
  statusCode,
  logSecurityEventFn,
}) => {
  if (!sourceIp || sourceIp === "unknown") return;

  const state = getOrInitState(`ip:${sourceIp}`, "IP");
  state.totalRequests += 1;
  const now = Date.now();

  // Gradual trust decay on normal 2xx traffic
  if (statusCode >= 200 && statusCode < 300 && state.riskScore > 0) {
    state.riskScore = Math.max(0, state.riskScore - 1);
  }

  // Track 401/403/404 bursts
  if (statusCode === 401 || statusCode === 403 || statusCode === 404) {
    state.recentErrors = state.recentErrors.filter((ts) => now - ts < WINDOW_MS);
    state.recentErrors.push(now);

    if (state.recentErrors.length === 8 && logSecurityEventFn) {
      await logSecurityEventFn({
        userId: userId || null,
        eventType: "ERROR_BURST_ANOMALY",
        severity: "HIGH",
        requestMethod: "BEHAVIOR",
        requestPath: path,
        sourceIp,
        description: `Detected ${state.recentErrors.length} error responses (401/403/404) within 30s from IP ${sourceIp}.`,
      });
    }
  }

  // Track rapid distinct resource enumeration (/api/profiles/:id, /api/records/:id, /api/u/:username)
  if (/^\/api\/(profiles|records|u|submissions)\//.test(path)) {
    state.recentEndpoints = state.recentEndpoints.filter((item) => now - item.ts < WINDOW_MS);
    state.recentEndpoints.push({ ts: now, path });
    const distinctCount = new Set(state.recentEndpoints.map((e) => e.path)).size;

    if (distinctCount === 6 && logSecurityEventFn) {
      await logSecurityEventFn({
        userId: userId || null,
        eventType: "ENUMERATION_ANOMALY",
        severity: "HIGH",
        requestMethod: "BEHAVIOR",
        requestPath: path,
        sourceIp,
        description: `Detected rapid resource enumeration (${distinctCount} distinct endpoints in 30s) from IP ${sourceIp}.`,
      });
    }
  }

  if (state.totalRequests % 5 === 0 || state.riskScore > 0) {
    await persistBehaviorProfile(state);
  }
};

export const resetIpBehaviorRisk = async (ip) => {
  const key = `ip:${ip}`;
  const state = stateMap.get(key);
  if (state) {
    state.riskScore = 0;
    state.blockedTriggered = false;
    state.recentErrors = [];
    state.recentEndpoints = [];
    await persistBehaviorProfile(state);
  }
};
