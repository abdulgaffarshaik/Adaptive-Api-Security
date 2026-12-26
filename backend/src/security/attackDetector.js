import jwt from "jsonwebtoken";
import { getClientIp } from "../logging/logger.js";
import { logSecurityEvent } from "../services/securityEventService.js";

const resolveUserId = (req) => {
  if (req.user?.userId) return req.user.userId;
  const auth = req.headers.authorization;
  const token = auth && auth.startsWith("Bearer ") ? auth.split(" ")[1] : null;
  if (!token || !process.env.JWT_SECRET) return null;
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, {
      issuer: "adaptive-api-security",
      audience: "adaptive-api-client",
    });
    return decoded?.userId || null;
  } catch {
    return null;
  }
};

const SQLI_PATTERNS = [
  /(\bunion\s+(all\s+)?select\b)/i,
  /(\bselect\b.+\bfrom\b)/i,
  /(\binsert\s+into\b|\bupdate\b.+\bset\b|\bdelete\s+from\b|\bdrop\s+(table|database|user)\b)/i,
  /(['"`]\s*(or|and)\s*['"`]?\d+['"`]?\s*=\s*['"`]?\d+)/i,
  /(\bor\s+1\s*=\s*1\b|\band\s+1\s*=\s*1\b)/i,
  /(;\s*(drop|delete|insert|update|alter|exec)\b|--\s*$)/i,
];

const XSS_PATTERNS = [
  /<\s*script\b[^>]*>/i,
  /javascript\s*:/i,
  /\bon(error|load|click|mouseover|focus|submit)\s*=/i,
  /<\s*(iframe|object|embed|svg)\b[^>]*>/i,
];

const collectStrings = (value, out = []) => {
  if (typeof value === "string") {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
  } else if (value && typeof value === "object") {
    for (const val of Object.values(value)) collectStrings(val, out);
  }
  return out;
};

const detectPayloadThreat = (inputs) => {
  for (const str of inputs) {
    for (const pattern of SQLI_PATTERNS) {
      if (pattern.test(str)) {
        return { type: "SQL_INJECTION_ATTEMPT", severity: "CRITICAL", sample: str.slice(0, 180) };
      }
    }
    for (const pattern of XSS_PATTERNS) {
      if (pattern.test(str)) {
        return { type: "XSS_ATTEMPT", severity: "HIGH", sample: str.slice(0, 180) };
      }
    }
  }
  return null;
};

export const attackDetectionMiddleware = async (req, res, next) => {
  const inputs = [
    req.originalUrl,
    ...collectStrings(req.query),
    ...collectStrings(req.params),
    ...collectStrings(req.body),
  ];

  const threat = detectPayloadThreat(inputs);
  if (!threat) {
    return next();
  }

  const sourceIp = getClientIp(req);
  await logSecurityEvent({
    userId: resolveUserId(req),
    eventType: threat.type,
    severity: threat.severity,
    requestMethod: req.method,
    requestPath: req.originalUrl,
    sourceIp,
    description: `Blocked malicious payload detected (${threat.type}): "${threat.sample}"`,
  });

  return res.status(403).json({
    success: false,
    code: threat.type,
    message: `Request blocked by Adaptive API Security (${threat.type}).`,
  });
};
