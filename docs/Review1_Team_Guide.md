# Review 1 — Team Guide & Project Briefing Document
**Project Title:** An Adaptive Behavioral Security Monitoring and Attack Detection for Dynamic REST APIs (*AlgoForge Platform*)  
**Department:** IV B.Tech CSE (CIC) — Batch 14  
**Review Date:** 17 December 2026  

---

## 1. Team Members & Responsibilities

| # | Name | Role | Owned Modules |
| :--- | :--- | :--- | :--- |
| 1 | **Shanmuka Sai** | **Team Lead — Backend** | Express 5 REST API, JWT + `TOKEN_VERSION` auth, Winston JSON telemetry, SSE real-time streams, Adaptive Behavioral Risk Engine, Admin containment APIs |
| 2 | **Vishnu Teja** | **Database Engineer** | Oracle Database (`XEPDB1` / `ADAPTIVE_API`), schema design, 10 normalized tables, foreign keys, check constraints, indexes, migrations |
| 3 | **Nagesh** | **Frontend Developer** | React 19 + Vite UI (`AlgoForge`), 4 switchable themes, real URL routing (`/u/:username`), 2FA-style Forgot Password, Built-in Company Mail Inbox, Admin SOC Dashboard |
| 4 | **Abdul** | **Splunk SIEM & 3 Attacks** | **BOLA**, **SQL Injection (SQLi)**, **XSS** detection + Splunk Enterprise config templates (`inputs.conf`, SPL searches, alerts, dashboard XML) |
| 5 | **Harinandhan** | **3 Attacks & Containment** | **Brute-Force + IP Block**, **BFLA (Privilege Escalation)**, **Mass Assignment / Scraping** detection + automated containment verification |

---

## 2. Project Introduction & Core Idea

### What Problem Are We Solving?
Modern dynamic REST APIs face runtime attacks (like **BOLA**, **SQLi**, **XSS**, **Brute-Force**, **BFLA**, and **Mass Assignment**) that bypass static firewalls and schema validators. Existing academic approaches rely on offline log analysis or heavy black-box ML models that introduce latency, retraining overhead, and poor explainability.

### Our Solution (*Zero-ML, Explainable, Real-Time Security*)
We built **AlgoForge**, a real **LeetCode-style coding platform** protected silently in the background by deterministic behavioral monitoring, adaptive risk scoring (`0–100`), instant containment, and structured SIEM telemetry ready for **Splunk Enterprise**.

### Tech Stack
- **Backend:** Node.js (`v22`), Express 5, `oracledb`, `bcrypt`, `jsonwebtoken`, `winston`, `nodemailer`
- **Database:** Oracle Database XE (`localhost:1521/XEPDB1`)
- **Frontend:** React 19, Vite 8, CSS Multi-Theme System, Server-Sent Events (`EventSource`)
- **SIEM (Review 2):** Splunk Enterprise (`_json` ingestion from `backend/logs/security.log`)

### Request Processing Flow
```
Client Request
  │
  ▼
1. Telemetry Logger (Winston JSON → backend/logs/security.log + Admin SSE)
  │
  ▼
2. NAT-Aware IP Block & Sliding-Window Rate Limiter (BLOCKED_IPS)
  │
  ▼
3. Payload Attack Detector (SQL Injection & XSS)
  │
  ▼
4. Session-Versioned JWT Auth & Role Guard (BFLA, TOKEN_VERSION, MUST_CHANGE_PASSWORD)
  │
  ▼
5. Route Controllers & Mass Assignment Guard (BOLA on /u/:username, Submissions CRUD)
  │
  ▼
6. Adaptive Behavioral Risk Engine (0–100 score in BEHAVIOR_PROFILES)
   ├── Suspends ONLY the attacker account & kills attacker session
   ├── Blocks attacking IP for unauthenticated / abusive traffic
   └── Keeps legitimate user working uninterrupted + sends live warning & Company Mail
```

---

## 3. Oracle Database Tables (10 Tables)

1. **`APP_USERS`** — Users, bcrypt password hashes, `ROLE` (`user`/`admin`), `ACCOUNT_STATUS` (`active`/`locked`/`disabled`), `FAILED_LOGIN_ATTEMPTS`, `LOCKED_UNTIL`, `TOKEN_VERSION`, `MUST_CHANGE_PASSWORD`
2. **`USER_PROFILES`** — `FULL_NAME`, `BIO` linked to `APP_USERS`
3. **`CODING_PROBLEMS`** — LeetCode-style problems (`TITLE`, `DIFFICULTY`, `CATEGORY`, `DESCRIPTION`, `STARTER_CODE`)
4. **`CODE_SUBMISSIONS`** — User code submissions linked to `APP_USERS` & `CODING_PROBLEMS`
5. **`API_RECORDS`** — Protected resource table for object-level access testing
6. **`SECURITY_EVENTS`** — All runtime detections (`EVENT_TYPE`, `SEVERITY`, `SOURCE_IP`, `REQUEST_PATH`, `DESCRIPTION`)
7. **`BLOCKED_IPS`** — Temporary/persistent IP denylist with expiry timestamps
8. **`BEHAVIOR_PROFILES`** — Adaptive `0–100` risk score per IP and per user
9. **`COMPANY_EMAILS`** — Built-in company mailbox storing security warnings, 2FA OTPs, and Splunk alerts
10. **`SECURITY_AUDIT_LOGS`** — Admin containment action history (unlock, suspend, incident password reset, unblock IP)

---

## 4. The 6 Attacks Covered

| # | Attack Vector | How It Happens in AlgoForge | Detection & Response |
| :--- | :--- | :--- | :--- |
| 1 | **BOLA** | `user105` tampers URL `/u/user105` → `/u/user104` (existing user) | `403 BOLA_BLOCKED`, `user105` suspended & kicked out, `user104` stays active + gets live warning & Company Mail |
| 2 | **SQL Injection** | `' OR 1=1--` or `UNION SELECT` in problem search / body | `403 SQL_INJECTION_ATTEMPT` (`CRITICAL`), IP blocked, risk `+45` |
| 3 | **XSS** | `<script>alert(1)</script>` or `onerror=` in bio / query | `403 XSS_ATTEMPT` (`HIGH`), IP blocked, risk `+35` |
| 4 | **Brute-Force** | 5+ failed login attempts on an account | `423 BRUTE_FORCE_LOCKED` (`CRITICAL`), account locked + IP blocked + victim notified |
| 5 | **BFLA** | Normal user calls `/api/admin/*` or `POST /api/problems` | `403 BFLA_BLOCKED` (`HIGH`), privilege escalation logged & attacker contained |
| 6 | **Mass Assignment** | Sending `"role": "admin"` or `"accountStatus": "active"` in request body | `403 MASS_ASSIGNMENT_BLOCKED` (`HIGH`), forbidden fields rejected |

*(Bonus: Behavioral Enumeration & Error-Burst anomalies + Sliding-Window Rate Limiting automatically block abusive IPs when risk score reaches `>= 80/100`.)*

---

## 5. Completed Part (Review 1) vs. Still Balanced Part (Review 2)

### Completed (Showing in Review 1 — 17 Dec)
- Full **AlgoForge** LeetCode-style backend API + 6 real-time attack detectors + Adaptive Risk Engine (`0–100`).
- **Oracle DB** schema (all 10 tables, constraints, indexes) verified live.
- **React Frontend** with clean public landing page (no security spoilers), **4 switchable themes** (`Midnight`, `Emerald`, `Crimson`, `Daylight`), real URL routing (`/login`, `/register`, `/forgot-password`, `/u/:username`, `/u/:username/submissions`, `/u/:username/inbox`, `/u/:username/profile`).
- **2FA-style Forgot Password** flow (Email + New Password + Confirm Password → 6-digit OTP verification).
- **Zero-Disruption Containment** (instant SSE `session_terminated` for attacker, non-blocking `security_warning` banner + **Built-in Company Mail Inbox** for legitimate user).
- **Admin SOC Dashboard** with live SSE stream, traffic sparkline, threat breakdown, risk scores, containment actions, and `backend/logs/security.log` JSON telemetry output.
- Functional API tests (`10/10` passed) & latency benchmark (`~11.18 ms` avg on authenticated `/api/records`).

### Still Balanced Part (Review 2 / Final Review)
1. **Splunk Enterprise Installation & Live Integration:** Create `adaptive_api_security` index and ingest `backend/logs/security.log` continuously (`_json` sourcetype).
2. **Splunk Correlation Searches & Alerts:** Deploy saved SPL queries & real-time alert rules in Splunk Web.
3. **Splunk Security Dashboard:** Import `security_dashboard.xml` and capture live visualizations.
4. **Closed-Loop Splunk Webhook Testing:** Trigger Splunk alerts → automatically call `POST /api/integrations/splunk-alert` → block IP + deliver `splunk-siem@algoforge.io` alert to Company Mail.
5. **Optional External Gmail SMTP:** Configure real SMTP credentials in `backend/.env` for external inbox delivery alongside Company Mail.
6. **Final Paper & Comparative Evaluation:** Finalize detection accuracy, overhead graphs, and research paper draft.

---

## 6. Key Conflicts / Engineering Challenges & How We Solved Them

Reviewers love hearing **real problems** you encountered and solved:

1. **Auth Middleware Bug (`authHeader.startsWith("Bearer ")`):**
   - *Conflict:* Valid Bearer tokens were accidentally rejected with `401` due to a missing `!` operator.
   - *Fix:* Fixed the negation and added live DB session checks (`ACCOUNT_STATUS`, `TOKEN_VERSION`, `MUST_CHANGE_PASSWORD`).
2. **Oracle CHECK Constraint Case Mismatch:**
   - *Conflict:* Inserting `'ADMIN'`/`'ACTIVE'` threw `ORA-02290` because the existing Oracle constraints enforced lowercase `'user'`/`'admin'` and `'active'`/`'locked'`/`'disabled'`.
   - *Fix:* Inspected `user_constraints` and aligned all SQL queries and schema definitions.
3. **Shared-IP / NAT Blocking Legitimate Users:**
   - *Conflict:* When `user105` attacked from the same PC/Wi-Fi IP (`::1`) as `user104`, blocking `::1` stopped `user104`'s work too.
   - *Fix:* Implemented **Identity-Aware NAT-Safe Containment** — only `user105` is suspended & terminated, while already-authenticated active users (`user104`) continue working uninterrupted and receive a live warning + Company Mail.
4. **BOLA False Positives on Non-Existent Usernames:**
   - *Conflict:* Typing a typo URL like `/u/xyz999` triggered a `BOLA_ATTEMPT` alert instead of a `404`.
   - *Fix:* Added an `APP_USERS` existence check before classifying a request as BOLA — `404` for non-existent users, `403 BOLA_ATTEMPT` only for existing users.
5. **Instant Session Termination with Stateless JWTs:**
   - *Conflict:* Changing a compromised user's password in Oracle didn't invalidate their already-issued JWT.
   - *Fix:* Added `TOKEN_VERSION` verification on every request + real-time SSE push (`session_terminated`) to kick out terminated sessions in `<100ms`.
6. **Public Homepage Spoilers & External Gmail Dependency:**
   - *Conflict:* Showing internal defense details on the public landing page exposed our architecture, and external Gmail SMTP required app passwords during offline demos.
   - *Fix:* Redesigned `/` as a pure coding platform (`AlgoForge`) and built an internal **Company Mail Inbox (`COMPANY_EMAILS`)** in Oracle DB with real-time SSE delivery.

---

## 7. Quick Pre-Demo Checklist & 5-Minute Live Flow (17 Dec)

1. Run `npm run unblock` inside `backend/` so no old test IPs are blocked.
2. Start **Backend** (`cd backend && npm start`) and **Frontend** (`cd frontend && npm run dev`).
3. **Demo Order:**
   - **Landing Page & Themes** (Show `Midnight`, `Emerald`, `Crimson`, `Daylight`) → **Nagesh**
   - **Register / Strong Password Regex / 2FA Forgot Password** → **Shanmuka Sai**
   - **Oracle DB (10 tables live in SQL Developer)** → **Vishnu Teja**
   - **`user104` solving `Two Sum` on `/u/user104`** → **Nagesh**
   - **Window 2 (`user105`) triggers BOLA (`/u/user104`), SQLi, XSS** → **Abdul**
   - **Brute-Force (5 wrong logins), BFLA (`POST /api/problems`), Mass Assignment (`role: "admin"`)** → **Harinandhan**
   - **Show `user104` uninterrupted + Live Security Warning + Company Mail Inbox + `backend/logs/security.log` (ready for Splunk in Review 2)** → **Shanmuka Sai**

---

## 8. Expected Reviewer Viva Questions & Short Answers

- **Q: Why didn't you use Machine Learning?**  
  **A:** ML models require training datasets, periodic retraining, higher latency, and act as black boxes. Deterministic behavioral correlation + risk scoring gives explainable root-cause alerts with `~11 ms` average API latency and zero retraining delay.
- **Q: What happens if a legitimate user (`user104`) is actively coding when `user105` attacks?**  
  **A:** Only `user105` is suspended and kicked out. `user104` stays active (zero work loss) and receives a non-blocking SSE warning banner + Company Mail recommending a password rotation.
- **Q: How do you immediately log out a user when JWT is stateless?**  
  **A:** Every JWT embeds a `tokenVersion` matched against `APP_USERS.TOKEN_VERSION` on every request. Incrementing it + emitting an SSE `session_terminated` event revokes the token instantly.
- **Q: Where is Splunk right now?**  
  **A:** Our backend already generates Splunk-ready `_json` telemetry in `backend/logs/security.log`, and the Splunk configs (`inputs.conf`, SPL searches, dashboard XML, webhook controller) are prepared for live ingestion and visualization in Review 2.
