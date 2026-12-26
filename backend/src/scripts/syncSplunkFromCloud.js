import fs from "fs";
import path from "path";

const CLOUD_API_URL = (
  process.env.CLOUD_API_URL || "https://adaptive-api-security-backend.onrender.com/api"
).replace(/\/$/, "");
const SYNC_EMAIL = process.env.SPLUNK_SYNC_EMAIL || "admin@security.local";
const SYNC_PASS = process.env.SPLUNK_SYNC_PASS || "AdminSecurity@2026";
const POLL_INTERVAL_MS = 5000;

const logDir = path.resolve(process.cwd(), "logs");
const logFile = path.join(logDir, "security.log");
const stateFile = path.join(logDir, ".splunk_sync_state.json");

if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

const loadLastEventId = () => {
  try {
    if (fs.existsSync(stateFile)) {
      const data = JSON.parse(fs.readFileSync(stateFile, "utf8"));
      return Number(data.lastEventId || 0);
    }
  } catch {
    // ignore corrupt state
  }
  return 0;
};

const saveLastEventId = (lastEventId) => {
  fs.writeFileSync(stateFile, JSON.stringify({ lastEventId }, null, 2), "utf8");
};

let authToken = null;
let lastEventId = loadLastEventId();

const loginAdmin = async () => {
  const res = await fetch(`${CLOUD_API_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: SYNC_EMAIL, password: SYNC_PASS }),
  });
  const data = await res.json();
  if (!res.ok || !data.token) {
    throw new Error(data.message || `Login failed (${res.status})`);
  }
  authToken = data.token;
};

const syncOnce = async () => {
  if (!authToken) {
    await loginAdmin();
  }

  let res = await fetch(`${CLOUD_API_URL}/admin/overview`, {
    headers: { Authorization: `Bearer ${authToken}` },
  });

  if (res.status === 401) {
    await loginAdmin();
    res = await fetch(`${CLOUD_API_URL}/admin/overview`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
  }

  if (!res.ok) {
    throw new Error(`Overview fetch failed (${res.status})`);
  }

  const data = await res.json();
  const events = Array.isArray(data.events) ? data.events : [];
  const newEvents = events
    .filter((ev) => Number(ev.eventId) > lastEventId)
    .sort((a, b) => Number(a.eventId) - Number(b.eventId));

  if (newEvents.length === 0) return;

  const lines = newEvents.map((ev) =>
    JSON.stringify({
      description: ev.description || "",
      eventType: ev.eventType,
      level: ev.severity === "CRITICAL" || ev.severity === "HIGH" ? "error" : "warn",
      logCategory: "SECURITY_EVENT",
      message: "security_event",
      requestMethod: ev.requestMethod || null,
      requestPath: ev.requestPath || null,
      service: "adaptive-api-security",
      severity: ev.severity || "LOW",
      sourceIp: ev.sourceIp || "unknown",
      timestamp: ev.createdAt ? new Date(ev.createdAt).toISOString() : new Date().toISOString(),
      userId: ev.userId ?? null,
    })
  );

  fs.appendFileSync(logFile, lines.join("\n") + "\n", "utf8");
  lastEventId = Number(newEvents[newEvents.length - 1].eventId);
  saveLastEventId(lastEventId);
  console.log(`[Splunk Sync] Appended ${newEvents.length} live cloud event(s) (latest ID: ${lastEventId})`);
};

console.log(`[Splunk Sync] Connecting to ${CLOUD_API_URL} ...`);
console.log(`[Splunk Sync] Writing live events to ${logFile}`);

const runOnce = process.argv.includes("--once");

const runLoop = async () => {
  try {
    await syncOnce();
  } catch (err) {
    console.error(`[Splunk Sync] Error: ${err.message}`);
  } finally {
    if (!runOnce) {
      setTimeout(runLoop, POLL_INTERVAL_MS);
    }
  }
};

runLoop();
