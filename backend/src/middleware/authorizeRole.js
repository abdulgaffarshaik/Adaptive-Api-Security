import { getClientIp } from "../logging/logger.js";
import { logSecurityEvent } from "../services/securityEventService.js";

export const authorizeRole = (...allowedRoles) => {
  return async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    const userRole = String(req.user.role).toUpperCase();
    const normalizedRoles = allowedRoles.map((role) =>
      String(role).toUpperCase()
    );

    if (!normalizedRoles.includes(userRole)) {
      await logSecurityEvent({
        userId: req.user.userId,
        eventType: "BFLA_PRIVILEGE_ESCALATION",
        severity: "HIGH",
        requestMethod: req.method,
        requestPath: req.originalUrl,
        sourceIp: getClientIp(req),
        description: `User ${req.user.username} (role=${req.user.role}) attempted unauthorized access to privileged endpoint ${req.method} ${req.originalUrl}.`,
      });

      return res.status(403).json({
        success: false,
        code: "BFLA_BLOCKED",
        message: "You do not have permission to access this resource.",
      });
    }
    next();
  };
};
