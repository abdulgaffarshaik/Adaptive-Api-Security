# Verification & Performance Test Report

**Environment:** Node.js `v22.18.0`, Express 5, Oracle Database (`XEPDB1`), React 19 + Vite 8

---

## 1. Functional API Test Suite (`tests/api-tests/run_api_tests.py`)
**Result:** **10 / 10 Passed**
- `GET /api/health` -> `200 OK`
- `POST /api/users` -> `201 Created` & duplicate check (`409 Conflict`)
- `POST /api/auth/login` -> `200 OK`
- `GET /api/auth/me` -> `200 OK`
- `GET /api/profiles/:userId` & `PUT /api/profiles/:userId` -> `200 OK`
- `POST /api/records`, `GET /api/records?search=Test`, `DELETE /api/records/:recordId` -> `201` / `200 OK`

---

## 2. Runtime Latency Benchmark (`tests/performance/benchmark_api.py`)
**Sample Size:** 30 authenticated `GET /api/records` requests (with live behavioral telemetry + Oracle DB query)
- **Min:** `5.89 ms`
- **Average:** `11.18 ms`
- **P95:** `19.37 ms`
- **Max:** `27.19 ms`

---

## 3. Attack Simulation & Containment (`tests/attack-simulations/simulate_attacks.py`)
**Result:** **10 / 10 Scenarios Verified**
1. **SQL Injection (`?q=' OR 1=1--`)**: Blocked (`403 SQL_INJECTION_ATTEMPT`), `CRITICAL` event logged.
2. **BOLA (`/api/profiles/1` by unauthorized user)**: Blocked (`403 BOLA_BLOCKED`), `HIGH` event logged.
3. **XSS (`?q=<script>alert(1)</script>`)**: Blocked (`403 XSS_ATTEMPT`), `HIGH` event logged.
4. **Adaptive Risk Auto-Block**: Attacker IP reached `100/100` risk score -> subsequent requests blocked (`403 IP_BLOCKED`) and `ADAPTIVE_RISK_BLOCK` (`CRITICAL`) logged.
5. **Incident Password Reset + Instant Session Termination**: Admin reset issued temporary password, incremented `TOKEN_VERSION`, and immediately invalidated victim's active JWT (`401 SESSION_TERMINATED`).
6. **Brute-Force Detection**: 5 failed logins locked the account (`423 BRUTE_FORCE_LOCKED`) and triggered `BRUTE_FORCE_DETECTED` + `ADAPTIVE_RISK_BLOCK`.

---

## 4. Frontend Production Build (`frontend/`)
- `npm run build` (`vite build`): **Passed** (`20 modules`, `0 errors`).
