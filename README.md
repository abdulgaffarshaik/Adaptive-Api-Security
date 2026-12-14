# Adaptive Behavioral Security Monitoring & Attack Detection for Dynamic REST APIs

A SIEM-driven runtime security monitoring and automated containment framework built with **Node.js**, **Express.js**, **Oracle Database (`XEPDB1`)**, **React (Vite)**, and **Splunk Enterprise** (without ML).

---

## Project Structure

- `backend/` — Express 5 REST API, Winston JSON telemetry, SQLi/XSS/BOLA/Brute-Force detection, IP rate limiting, Nodemailer alerts, and Admin containment endpoints.
- `frontend/` — React 19 + Vite UI with User Portal (including BOLA/SQLi/XSS test controls), Forced Password Change screen, and Admin Security Operations Dashboard.
- `database/` — Oracle SQL schema (`schema.sql`) and migrations (`migrations/001_adaptive_security.sql`).
- `splunk/` — Splunk `inputs.conf`, SPL correlation searches, alert rules, and XML dashboard.
- `tests/attack-simulations/` — Automated Python script (`simulate_attacks.py`) to simulate SQLi, XSS, BOLA, brute-force, and session termination.

---

## Quick Start

### 1. Database Setup (Oracle XE `XEPDB1`)
Ensure Oracle XE is running on `localhost:1521/XEPDB1` with user `adaptive_api`. Run the migration/seed script:
```powershell
cd A:\Main_Project\Adaptive-Api-Security\backend
node src/scripts/applyMigrations.js
```
Seeded Admin credentials: `admin@security.local` / `AdminSecurity@2026`

### 2. Start Backend
```powershell
cd A:\Main_Project\Adaptive-Api-Security\backend
npm start
```
Backend runs on `http://localhost:5000` and writes structured JSON logs to `backend/logs/security.log`.

### 3. Start Frontend
```powershell
cd A:\Main_Project\Adaptive-Api-Security\frontend
npm run dev
```
Open `http://localhost:5173`.

### 4. Run Attack Simulation
With the backend running:
```powershell
python A:\Main_Project\Adaptive-Api-Security\tests\attack-simulations\simulate_attacks.py
```

### 5. Connect Splunk Enterprise (Optional / Phase 4)
1. Install **Splunk Enterprise** for Windows.
2. Create an index named `adaptive_api_security`.
3. Add `A:\Main_Project\Adaptive-Api-Security\backend\logs\security.log` as a File Monitor input with `sourcetype = _json` (see `splunk/inputs/inputs.conf`).
4. Import the dashboard from `splunk/dashboards/security_dashboard.xml` and saved searches from `splunk/searches/correlation_searches.spl`.
