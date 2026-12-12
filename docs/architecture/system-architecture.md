# System Architecture: Adaptive Behavioral Security Monitoring & Attack Detection

## 1. Overview
This framework implements a **non-ML, SIEM-driven runtime security monitoring and automated containment system** for dynamic REST APIs using:
- **Runtime API & Middleware Layer:** Node.js + Express.js
- **Persistent Storage:** Oracle Database (`XEPDB1`)
- **Structured Telemetry & SIEM:** Winston JSON logs + Splunk Enterprise
- **Real-Time SOC & User Interface:** React 19 + Vite (Server-Sent Events)
- **Alerting:** Nodemailer (SMTP)

## 2. Request Processing Pipeline
1. **IP Block & Sliding-Window Rate Limiter** (`backend/src/mitigation/rateLimiter.js`)
   - Denies requests from `BLOCKED_IPS` (`403 IP_BLOCKED`).
   - Enforces configurable per-IP request rate (`429 RATE_LIMIT_EXCEEDED`) and automatically persists temporary IP blocks.
2. **Structured HTTP Telemetry** (`backend/src/logging/logger.js`)
   - Captures method, path, status code, latency (`ms`), source IP, and user identity.
   - Writes JSON events to `backend/logs/security.log` and streams live to the React SOC Dashboard via SSE (`/api/admin/stream`).
3. **Payload Threat Inspection** (`backend/src/security/attackDetector.js`)
   - Scans URL, query parameters, route parameters, and JSON bodies for SQL Injection (`CRITICAL`) and XSS (`HIGH`) patterns.
4. **Session-Versioned JWT & Object-Level Authorization** (`authMiddleware.js`, `profileController.js`, `recordController.js`)
   - Validates JWT signature + live DB `ACCOUNT_STATUS`, `TOKEN_VERSION`, and `MUST_CHANGE_PASSWORD`.
   - Enforces object ownership on `/api/profiles/:userId` and `/api/records/:recordId`, logging cross-user attempts as `BOLA_ATTEMPT` (`HIGH`).
5. **Adaptive Behavioral Risk Engine** (`backend/src/security/behaviorEngine.js`)
   - Maintains deterministic `0–100` risk profiles (`BEHAVIOR_PROFILES`) per IP and User:
     - `SQL_INJECTION_ATTEMPT`: `+45`
     - `BRUTE_FORCE_DETECTED`: `+50`
     - `XSS_ATTEMPT`: `+35`
     - `RATE_LIMIT_EXCEEDED`: `+35`
     - `BOLA_ATTEMPT`: `+25`
     - `ENUMERATION_ANOMALY` (6+ distinct resource IDs in 30s): `+25`
     - `ERROR_BURST_ANOMALY` (8+ `401/403/404` responses in 30s): `+20`
     - `FAILED_LOGIN`: `+12`
   - Normal `2xx` traffic decays risk by `-1` per request.
   - When an IP reaches `RISK_SCORE >= 80`, the system triggers `ADAPTIVE_RISK_BLOCK` (`CRITICAL`) and blocks the IP automatically.

## 3. Incident Containment & Session Termination Workflow
When an attack targets a legitimate user (e.g., `user101` brute-forcing `user102`):
1. The admin triggers **Incident Reset PW** (`POST /api/admin/users/:userId/incident-reset`).
2. `TOKEN_VERSION` increments in `APP_USERS`, immediately invalidating all active JWTs and pushing `session_terminated` over SSE (`/api/auth/stream`) to force-logout active browser sessions.
3. A temporary password is set with `MUST_CHANGE_PASSWORD = 1`, and an incident email is dispatched to the legitimate user.
4. Upon logging in with the temporary password, the user is restricted to `/api/auth/change-password` until a new strong password is set.
