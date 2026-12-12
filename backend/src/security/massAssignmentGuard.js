import { getClientIp } from "../logging/logger.js";
import { logSecurityEvent } from "../services/securityEventService.js";

const FORBIDDEN_FIELDS = new Set([
  "role",
  "accountstatus",
  "account_status",
  "tokenversion",
  "token_version",
  "mustchangepassword",
  "must_change_password",
  "failedloginattempts",
  "failed_login_attempts",
]);

export const massAssignmentGuard = async (req, res, next) => {
  if (!req.body || typeof req.body !== "object") {
    return next();
  }

  const tamperedKeys = Object.keys(req.body).filter((key) =>
    FORBIDDEN_FIELDS.has(key.toLowerCase())
  );

  if (tamperedKeys.length === 0) {
    return next();
  }

  const sourceIp = getClientIp(req);
  await logSecurityEvent({
    userId: req.user?.userId || null,
    eventType: "MASS_ASSIGNMENT_ATTEMPT",
    severity: "HIGH",
    requestMethod: req.method,
    requestPath: req.originalUrl,
    sourceIp,
    description: `Blocked parameter tampering / mass assignment attempt with privileged fields: [${tamperedKeys.join(", ")}]`,
  });

  return res.status(403).json({
    success: false,
    code: "MASS_ASSIGNMENT_BLOCKED",
    message: `Forbidden parameter(s) detected: ${tamperedKeys.join(", ")}`,
  });
};
