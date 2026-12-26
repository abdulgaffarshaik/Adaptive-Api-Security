import fs from "fs";
import path from "path";
import winston from "winston";
import { broadcastToAdmins } from "../realtime/eventStream.js";
import { observeHttpBehavior } from "../security/behaviorEngine.js";

const logDir = path.resolve(process.cwd(), "logs");
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

export const getClientIp = (req) => {
  const forwarded = req.headers["x-forwarded-for"];
  const raw = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === "string"
      ? forwarded.split(",")[0].trim()
      : req.ip || req.socket?.remoteAddress || "unknown";
  return raw.replace(/^::ffff:/, "");
};

export const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || "info",
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  defaultMeta: { service: "adaptive-api-security" },
  transports: [
    new winston.transports.File({
      filename: path.join(logDir, "security.log"),
      maxsize: 10 * 1024 * 1024,
      maxFiles: 5,
    }),
    new winston.transports.File({
      filename: path.join(logDir, "error.log"),
      level: "error",
    }),
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.printf(({ timestamp, level, message, eventType, severity, sourceIp }) => {
          const extra = eventType ? ` [${eventType}:${severity || "INFO"} ip=${sourceIp || "-"}]` : "";
          return `${timestamp} ${level}:${extra} ${message}`;
        })
      ),
    }),
  ],
});

export const sendToSplunkHec = (eventPayload) => {
  const hecUrl = process.env.SPLUNK_HEC_URL;
  const hecToken = process.env.SPLUNK_HEC_TOKEN;
  if (!hecUrl || !hecToken) return;

  fetch(hecUrl, {
    method: "POST",
    headers: {
      Authorization: `Splunk ${hecToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      time: Math.floor(Date.now() / 1000),
      host: process.env.SPLUNK_HOST || "adaptive-api-backend",
      sourcetype: "_json",
      index: process.env.SPLUNK_INDEX || "adaptive_api_security",
      event: eventPayload,
    }),
  }).catch((err) => {
    console.error("Splunk HEC forward error:", err.message);
  });
};

export const createTelemetryMiddleware = (logSecurityEventFn) => (req, res, next) => {
  const start = Date.now();
  res.on("finish", () => {
    const sourceIp = getClientIp(req);
    const telemetry = {
      logCategory: "HTTP_TELEMETRY",
      requestMethod: req.method,
      requestPath: req.originalUrl,
      statusCode: res.statusCode,
      durationMs: Date.now() - start,
      sourceIp,
      userId: req.user?.userId || null,
      username: req.user?.username || null,
      userAgent: req.headers["user-agent"] || null,
      timestamp: new Date().toISOString(),
    };

    logger.info("api_request", telemetry);
    sendToSplunkHec(telemetry);

    if (!req.originalUrl.startsWith("/api/admin/stream") && !req.originalUrl.startsWith("/api/auth/stream")) {
      broadcastToAdmins("http_telemetry", telemetry);
      observeHttpBehavior({
        sourceIp,
        userId: req.user?.userId || null,
        path: req.originalUrl.split("?")[0],
        statusCode: res.statusCode,
        logSecurityEventFn,
      }).catch((err) => console.error("Behavior observation error:", err.message));
    }
  });
  next();
};
