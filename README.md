# AlgoForge — Adaptive Behavioral Security Monitoring & Attack Detection for Dynamic REST APIs

> A **zero-ML, SIEM-driven runtime security monitoring and automated containment framework** protecting a dynamic LeetCode-style REST API platform using **Node.js, Express 5, Oracle Database (`XEPDB1`), React 19 (Vite), Server-Sent Events (SSE), and Splunk Enterprise**.

**IV B.Tech CSE (CIC) — Batch 14**

---

## Team Members & Module Ownership

| Member | Branch | Role | Module |
| :--- | :--- | :--- | :--- |
| **Shanmuka Sai** | `shannu` | Team Lead — Backend | Express API, JWT + `TOKEN_VERSION`, telemetry, SSE, risk engine, containment APIs |
| **Vishnu Teja** | `vishnu` | Database Engineer | Oracle DB (`XEPDB1`), 10 normalized tables, constraints, indexes, migrations |
| **Nagesh** | `nagesh` | Frontend Developer | React 19 UI (`AlgoForge`), 4 themes, `/u/:username` routing, Company Mail, SOC Dashboard |
| **Abdul** | `abdul` | Splunk SIEM & Security | **BOLA**, **SQLi**, **XSS** detection + Splunk configs & dashboards |
| **Harinandhan** | `hari` | Security & Splunk SIEM | **Brute-Force + IP Block**, **BFLA**, **Mass Assignment** + containment testing |

---

## Key Features

- **LeetCode-Style Coding Platform (`AlgoForge`)**
  - Clean developer landing page, 4 switchable themes (`Midnight`, `Emerald`, `Crimson`, `Daylight`), real URL routing (`/login`, `/register`, `/forgot-password`, `/u/:username`, `/u/:username/submissions`, `/u/:username/inbox`, `/u/:username/profile`).
  - 8 seeded LeetCode-style problems with search & difficulty filter, sandboxed `node:vm` JS evaluation, submission history, profile editor, and **2FA-style Forgot Password**.
- **Built-in Company Mail Inbox (`COMPANY_EMAILS`)**
  - Real-time in-app inbox delivered via SSE (`new_mail`) for security warnings, temporary password resets, 2FA OTPs, and Splunk webhook alerts — no external Gmail dependency required (optional SMTP supported via `.env`).
- **Identity-Aware Zero-Disruption Containment**
  - When an authenticated attacker (`user105`) targets a legitimate user (`user104`), **only the attacker account is suspended and immediately logged out** via `TOKEN_VERSION` + SSE (`session_terminated`), while `user104` continues working uninterrupted with a live warning banner + Company Mail alert.
- **Admin Security Operations Center (SOC)**
  - Real-time `● LIVE STREAM` SSE telemetry, traffic sparkline, threat vector breakdown, adaptive `0–100` risk score profiles, user containment (`Incident Reset PW`, `Unlock`, `Suspend`), blocked IP management, problem creation, email alerts, and audit trail.

---

## 6 Detected Attack Vectors

| # | Attack | Trigger Example | Automated Response |
| :-: | :--- | :--- | :--- |
| 1 | **BOLA** | `user105` accesses existing `/u/user104` workspace/submissions | `403 BOLA_BLOCKED`, attacker suspended & kicked out, victim alerted |
| 2 | **SQL Injection** | `' OR 1=1--` or `UNION SELECT` in query/body | `403 SQL_INJECTION_ATTEMPT` (`CRITICAL`), IP blocked, risk `+45` |
| 3 | **XSS** | `<script>alert(1)</script>` or `onerror=` in payload | `403 XSS_ATTEMPT` (`HIGH`), IP blocked, risk `+35` |
| 4 | **Brute-Force** | 5+ failed login attempts on an account | `423 BRUTE_FORCE_LOCKED` (`CRITICAL`), account locked + IP blocked |
| 5 | **BFLA** | Normal user calls `/api/admin/*` or `POST /api/problems` | `403 BFLA_BLOCKED` (`HIGH`), logged & attacker contained |
| 6 | **Mass Assignment** | Injecting `"role": "admin"` or `"accountStatus"` in body | `403 MASS_ASSIGNMENT_BLOCKED` (`HIGH`), request rejected |

*(Additional behavioral detection: sliding-window rate limiting, resource enumeration anomalies, error-burst detection, and automatic IP blocking at risk score `>= 80/100`.)*

---

## Project Structure

```text
Adaptive-Api-Security/
├── backend/       # Express 5 API, middleware, risk engine, SSE, Winston JSON logs, scripts
├── database/      # Oracle SQL schema.sql & incremental migrations (001–004)
├── frontend/      # React 19 + Vite UI (AlgoForge Workspace + Admin SOC Dashboard)
├── splunk/        # Reusable Splunk configs (inputs.conf, SPL searches, alerts, dashboard XML)
├── tests/         # Functional API tests, attack simulation script, latency benchmark
└── docs/          # Architecture docs, verification report, Review 1 Team Guide
```

### Oracle Database Schema (10 Tables)
`APP_USERS`, `USER_PROFILES`, `CODING_PROBLEMS`, `CODE_SUBMISSIONS`, `API_RECORDS`, `SECURITY_EVENTS`, `BLOCKED_IPS`, `BEHAVIOR_PROFILES`, `COMPANY_EMAILS`, `SECURITY_AUDIT_LOGS`.

---

## Quick Start

### 1. Configure Environment (`backend/.env`)
Copy `backend/.env.example` to `backend/.env` and set a strong `JWT_SECRET`:
```env
PORT=5000
JWT_SECRET=<generate-32-byte-random-hex>
JWT_EXPIRES_IN=1h
```
*(Optional SMTP variables in `.env.example` enable external email delivery alongside the built-in Company Mail Inbox.)*

### 2. Run Oracle DB Migrations (`localhost:1521/XEPDB1`)
```powershell
cd backend
npm install
node src/scripts/applyMigrations.js
node src/scripts/applyLeetcodeTables.js
node src/scripts/seedProblems.js
```

### 3. Start Backend & Frontend
```powershell
# Terminal 1 — Backend (http://localhost:5000)
cd backend
npm start

# Terminal 2 — Frontend (http://localhost:5173)
cd frontend
npm install
npm run dev
```

### 4. Useful Commands
```powershell
# Clear test IP blocks & reset behavior risk scores
cd backend
npm run unblock

# Run functional API tests, benchmark, and attack simulation (backend running)
python tests/api-tests/run_api_tests.py
python tests/performance/benchmark_api.py
python tests/attack-simulations/simulate_attacks.py
```

---

## Observed Verification Results
- **Functional API Tests (`tests/api-tests/run_api_tests.py`):** `10 / 10` passed
- **Authenticated `/api/records` Latency (`n=30`):** Min `5.89 ms` | Avg `11.18 ms` | P95 `19.37 ms` | Max `27.19 ms`
- **Attack Simulation (`tests/attack-simulations/simulate_attacks.py`):** `10 / 10` scenarios verified (SQLi, XSS, BOLA, Adaptive Risk Auto-Block, Incident Reset + Instant Session Termination, Brute-Force Lockout)
- **Frontend Production Build (`npm run build`):** Passed (`0` errors)

---

## Splunk Enterprise Integration (Review 2 / Deployment)
The backend emits standardized, application-agnostic JSON telemetry to `backend/logs/security.log`. To integrate Splunk Enterprise:
1. Create index `adaptive_api_security` in Splunk Web (`http://localhost:8000`).
2. Add `backend/logs/security.log` as a File Monitor input with `sourcetype = _json` (see `splunk/inputs/inputs.conf`).
3. Import `splunk/dashboards/security_dashboard.xml` and saved alerts from `splunk/alerts/savedsearches.conf`.
4. Point Splunk alert webhooks to `POST /api/integrations/splunk-alert` for closed-loop IP blocking & `splunk-siem@algoforge.io` Company Mail alerts.
