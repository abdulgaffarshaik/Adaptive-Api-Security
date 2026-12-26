import { dispatchEmail } from "../alerts/emailAlertService.js";
import { blockIpAddress } from "../mitigation/rateLimiter.js";
import { logSecurityEvent } from "../services/securityEventService.js";

export const handleSplunkAlertWebhook = async (req, res) => {
  const configuredSecret = process.env.SPLUNK_WEBHOOK_SECRET;
  const providedSecret = req.headers["x-splunk-webhook-secret"];

  if (configuredSecret && providedSecret !== configuredSecret) {
    return res.status(401).json({ success: false, message: "Invalid Splunk webhook secret." });
  }

  const result = req.body?.result || req.body || {};
  const sourceIp = result.sourceIp || result.src_ip || null;
  const alertName = req.body?.search_name || result.eventType || "SPLUNK_CORRELATION_ALERT";
  const targetEmail = result.targetEmail || null;

  if (sourceIp) {
    const eventTag = result.eventType ? ` [${result.eventType}]` : "";
    await blockIpAddress(sourceIp, `Blocked by Splunk alert: ${alertName}${eventTag}`, 30);
  }

  if (targetEmail) {
    await dispatchEmail({
      to: targetEmail,
      sender: "splunk-siem@algoforge.io",
      subject: `Splunk SIEM Security Alert: ${alertName}`,
      text: `Splunk SIEM detected suspicious activity (${alertName}) from IP ${sourceIp || "unknown"} targeting your account. The source IP has been blocked.`,
      category: "SPLUNK_SIEM_ALERT",
    });
  }

  await logSecurityEvent({
    userId: Number.isSafeInteger(Number(result.userId)) && Number(result.userId) > 0 ? Number(result.userId) : null,
    eventType: "SPLUNK_WEBHOOK_MITIGATION",
    severity: "HIGH",
    requestMethod: "POST",
    requestPath: "/api/integrations/splunk-alert",
    sourceIp,
    description: `Splunk triggered automated mitigation for alert "${alertName}".`,
  });

  return res.status(200).json({
    success: true,
    message: "Splunk alert processed.",
    blockedIp: sourceIp,
  });
};
