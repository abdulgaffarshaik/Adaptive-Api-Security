import { useCallback, useEffect, useState } from "react";
import { API_BASE, apiRequest } from "../api";

export default function AdminSocDashboard({ token, onSessionTerminated }) {
  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [telemetryFeed, setTelemetryFeed] = useState([]);
  const [trafficBins, setTrafficBins] = useState(() => Array(12).fill(0));
  const [liveConnected, setLiveConnected] = useState(false);
  const [activeTab, setActiveTab] = useState("events");
  const [actionMsg, setActionMsg] = useState("");
  const [resetResult, setResetResult] = useState(null);
  const [problems, setProblems] = useState([]);
  const [probTitle, setProbTitle] = useState("");
  const [probDifficulty, setProbDifficulty] = useState("EASY");
  const [probCategory, setProbCategory] = useState("ARRAYS");
  const [probDesc, setProbDesc] = useState("");
  const [probStarter, setProbStarter] = useState("function solve(input) {\n  // your code\n}");

  const loadData = useCallback(async () => {
    const [ovRes, usrRes, probRes] = await Promise.all([
      apiRequest("/admin/overview", { token, onSessionTerminated }),
      apiRequest("/admin/users", { token, onSessionTerminated }),
      apiRequest("/problems", { token, onSessionTerminated }),
    ]);
    if (ovRes.ok) setOverview(ovRes.data);
    if (usrRes.ok) setUsers(usrRes.data.users || []);
    if (probRes.ok) setProblems(probRes.data.problems || []);
  }, [token, onSessionTerminated]);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(id);
  }, [loadData]);

  // Real-time SSE stream for instant HTTP telemetry, security events, and risk updates
  useEffect(() => {
    const es = new EventSource(
      `${API_BASE}/admin/stream?token=${encodeURIComponent(token)}`
    );

    es.onopen = () => setLiveConnected(true);
    es.onerror = () => setLiveConnected(false);

    es.addEventListener("http_telemetry", (e) => {
      try {
        const item = JSON.parse(e.data);
        setTelemetryFeed((prev) => [item, ...prev].slice(0, 40));
        setTrafficBins((prev) => {
          const next = [...prev];
          next[next.length - 1] += 1;
          return next;
        });
      } catch {
        // ignore parse errors
      }
    });

    es.addEventListener("security_event", (e) => {
      try {
        const ev = JSON.parse(e.data);
        setOverview((prev) => {
          if (!prev) return prev;
          const nextEvents = [ev, ...(prev.events || [])].slice(0, 50);
          const nextSummary = {
            ...prev.summary,
            totalEvents: (prev.summary.totalEvents || 0) + 1,
            criticalCount:
              prev.summary.criticalCount + (ev.severity === "CRITICAL" ? 1 : 0),
            highCount: prev.summary.highCount + (ev.severity === "HIGH" ? 1 : 0),
            mediumCount:
              prev.summary.mediumCount + (ev.severity === "MEDIUM" ? 1 : 0),
            lowCount: prev.summary.lowCount + (ev.severity === "LOW" ? 1 : 0),
          };
          return { ...prev, summary: nextSummary, events: nextEvents };
        });
      } catch {
        // ignore
      }
    });

    es.addEventListener("risk_update", (e) => {
      try {
        const upd = JSON.parse(e.data);
        setOverview((prev) => {
          if (!prev) return prev;
          const existing = prev.behaviorProfiles || [];
          const idx = existing.findIndex((p) => p.profileKey === upd.profileKey);
          const updatedList =
            idx >= 0
              ? existing.map((p, i) => (i === idx ? { ...p, ...upd } : p))
              : [upd, ...existing];
          return {
            ...prev,
            behaviorProfiles: updatedList.sort((a, b) => b.riskScore - a.riskScore),
          };
        });
      } catch {
        // ignore
      }
    });

    const bucketTimer = setInterval(() => {
      setTrafficBins((prev) => [...prev.slice(1), 0]);
    }, 5000);

    return () => {
      clearInterval(bucketTimer);
      es.close();
    };
  }, [token]);

  const handleIncidentReset = async (u) => {
    const attackType = window.prompt(
      `Enter detected attack type targeting ${u.username}:`,
      "Brute-Force Attack"
    );
    if (!attackType) return;

    const res = await apiRequest(`/admin/users/${u.userId}/incident-reset`, {
      method: "POST",
      token,
      body: { attackType },
      onSessionTerminated,
    });
    if (res.ok) {
      setResetResult({
        username: u.username,
        email: u.email,
        temporaryPassword: res.data.temporaryPassword,
        attackType,
      });
      setActionMsg(res.data.message);
      loadData();
    } else {
      setActionMsg(res.data.message || "Reset failed.");
    }
  };

  const handleUserAction = async (userId, action) => {
    const res = await apiRequest(`/admin/users/${userId}/${action}`, {
      method: "POST",
      token,
      onSessionTerminated,
    });
    setActionMsg(res.data.message || "Action completed.");
    loadData();
  };

  const handleUnblockIp = async (ip) => {
    const res = await apiRequest(`/admin/blocked-ips/${encodeURIComponent(ip)}`, {
      method: "DELETE",
      token,
      onSessionTerminated,
    });
    setActionMsg(res.data.message || "IP unblocked.");
    loadData();
  };

  const handleTestEmail = async () => {
    const res = await apiRequest("/admin/test-email", {
      method: "POST",
      token,
      onSessionTerminated,
    });
    setActionMsg(res.data.message || "Test email triggered.");
    loadData();
  };

  const handleCreateProblem = async (e) => {
    e.preventDefault();
    const res = await apiRequest("/problems", {
      method: "POST",
      token,
      body: {
        title: probTitle,
        difficulty: probDifficulty,
        category: probCategory,
        description: probDesc,
        starterCode: probStarter,
      },
      onSessionTerminated,
    });
    if (res.ok) {
      setActionMsg(`Coding problem #${res.data.problemId} created!`);
      setProbTitle("");
      setProbDesc("");
      loadData();
    } else {
      setActionMsg(res.data.message || "Failed to create problem.");
    }
  };

  if (!overview) {
    return <div className="card">Loading Security Operations Dashboard...</div>;
  }

  const {
    summary,
    events = [],
    blockedIps = [],
    eventsByType = [],
    topAttackingIps = [],
    behaviorProfiles = [],
    auditLogs = [],
    recentEmails = [],
  } = overview;

  const maxBin = Math.max(1, ...trafficBins);
  const maxTypeCount = Math.max(1, ...eventsByType.map((e) => Number(e.count)));

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 14,
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h2 style={{ margin: 0 }}>Security Operations Center (SOC)</h2>
          <span className={`live-pill ${liveConnected ? "online" : "offline"}`}>
            {liveConnected ? "● LIVE STREAM" : "○ RECONNECTING"}
          </span>
        </div>
        <button className="btn btn-secondary btn-sm" onClick={loadData}>
          Sync DB Snapshot
        </button>
      </div>

      {actionMsg && <div className="alert alert-success">{actionMsg}</div>}

      {resetResult && (
        <div className="alert alert-warning">
          <strong>Incident Containment Executed for {resetResult.username}:</strong> Active
          sessions terminated immediately. Temporary password:{" "}
          <span className="mono">{resetResult.temporaryPassword}</span> (Email sent to{" "}
          {resetResult.email}).
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Total Events</div>
          <div className="kpi-value">{summary.totalEvents}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Critical</div>
          <div className="kpi-value" style={{ color: "var(--critical)" }}>
            {summary.criticalCount}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">High</div>
          <div className="kpi-value" style={{ color: "var(--warning)" }}>
            {summary.highCount}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Blocked IPs</div>
          <div className="kpi-value">{summary.blockedIpsCount}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Locked Accounts</div>
          <div className="kpi-value">{summary.lockedAccountsCount}</div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3>Real-Time API Traffic (5s intervals)</h3>
          <div className="spark-bars">
            {trafficBins.map((val, i) => (
              <div key={i} className="spark-col" title={`${val} requests`}>
                <div
                  className="spark-fill"
                  style={{ height: `${Math.max(6, (val / maxBin) * 100)}%` }}
                />
                <span className="spark-num">{val}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <h3>Top Threat Vectors</h3>
          {eventsByType.length === 0 ? (
            <p style={{ color: "var(--muted)" }}>No events recorded yet.</p>
          ) : (
            <div className="bar-list">
              {eventsByType.slice(0, 6).map((row) => (
                <div key={row.eventType} className="bar-row">
                  <span className="mono bar-label">{row.eventType}</span>
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{ width: `${(Number(row.count) / maxTypeCount) * 100}%` }}
                    />
                  </div>
                  <span className="mono bar-val">{row.count}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid-2">
        <div className="card table-wrap">
          <h3>Adaptive Behavioral Risk Profiles (0–100)</h3>
          {behaviorProfiles.length === 0 ? (
            <p style={{ color: "var(--muted)" }}>No behavioral anomalies scored yet.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Entity</th>
                  <th>Risk Score</th>
                  <th>Anomalies</th>
                  <th>Last Trigger</th>
                </tr>
              </thead>
              <tbody>
                {behaviorProfiles.map((bp) => {
                  const color =
                    bp.riskScore >= 80
                      ? "var(--critical)"
                      : bp.riskScore >= 40
                        ? "var(--warning)"
                        : "var(--success)";
                  return (
                    <tr key={bp.profileKey}>
                      <td className="mono">{bp.profileKey}</td>
                      <td style={{ minWidth: 140 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <div className="bar-track" style={{ flex: 1 }}>
                            <div
                              className="bar-fill"
                              style={{ width: `${bp.riskScore}%`, background: color }}
                            />
                          </div>
                          <span className="mono">{bp.riskScore}</span>
                        </div>
                      </td>
                      <td>{bp.anomalyCount}</td>
                      <td className="mono">{bp.lastEventType || "-"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="card table-wrap">
          <h3>Top Suspicious Source IPs</h3>
          {topAttackingIps.length === 0 ? (
            <p style={{ color: "var(--muted)" }}>No suspicious IPs detected yet.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Source IP</th>
                  <th>Events</th>
                </tr>
              </thead>
              <tbody>
                {topAttackingIps.map((row) => (
                  <tr key={row.sourceIp}>
                    <td className="mono">{row.sourceIp}</td>
                    <td>{row.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="tabs">
        {[
          ["events", `Live Events (${events.length})`],
          ["telemetry", `HTTP Telemetry (${telemetryFeed.length})`],
          ["users", `Users & Containment (${users.length})`],
          ["blocked", `Blocked IPs (${blockedIps.length})`],
          ["problems", `Problems (${problems.length})`],
          ["emails", `Email Alerts (${recentEmails.length})`],
          ["audit", `Audit Trail (${auditLogs.length})`],
        ].map(([tab, label]) => (
          <button
            key={tab}
            type="button"
            className={`tab-btn ${activeTab === tab ? "active" : ""}`}
            onClick={() => setActiveTab(tab)}
          >
            {label}
          </button>
        ))}
      </div>

      {activeTab === "events" && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Severity</th>
                <th>Event Type</th>
                <th>User</th>
                <th>Source IP</th>
                <th>Endpoint</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              {events.map((ev, idx) => (
                <tr key={ev.eventId ?? `live-${idx}`}>
                  <td className="mono">{new Date(ev.createdAt).toLocaleTimeString()}</td>
                  <td>
                    <span className={`badge sev-${ev.severity}`}>{ev.severity}</span>
                  </td>
                  <td className="mono">{ev.eventType}</td>
                  <td>{ev.username || ev.userId || "-"}</td>
                  <td className="mono">{ev.sourceIp || "-"}</td>
                  <td className="mono">
                    {ev.requestMethod} {ev.requestPath}
                  </td>
                  <td>{ev.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === "telemetry" && (
        <div className="card table-wrap">
          {telemetryFeed.length === 0 ? (
            <p style={{ color: "var(--muted)" }}>
              Waiting for live API requests on the SSE stream...
            </p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Method</th>
                  <th>Path</th>
                  <th>Status</th>
                  <th>Latency</th>
                  <th>Source IP</th>
                  <th>User</th>
                </tr>
              </thead>
              <tbody>
                {telemetryFeed.map((t, i) => (
                  <tr key={i}>
                    <td className="mono">{new Date(t.timestamp).toLocaleTimeString()}</td>
                    <td className="mono">{t.requestMethod}</td>
                    <td className="mono">{t.requestPath}</td>
                    <td>
                      <span
                        className={`badge ${
                          t.statusCode >= 400 ? "sev-HIGH" : "status-active"
                        }`}
                      >
                        {t.statusCode}
                      </span>
                    </td>
                    <td className="mono">{t.durationMs}ms</td>
                    <td className="mono">{t.sourceIp}</td>
                    <td>{t.username || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {activeTab === "users" && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Username</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th>Failed</th>
                <th>Token Ver</th>
                <th>Must Reset PW</th>
                <th>Containment Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.userId}>
                  <td>{u.userId}</td>
                  <td>{u.username}</td>
                  <td className="mono">{u.email}</td>
                  <td>{u.role}</td>
                  <td>
                    <span className={`badge status-${String(u.accountStatus).toLowerCase()}`}>
                      {u.accountStatus}
                    </span>
                  </td>
                  <td>{u.failedLoginAttempts}</td>
                  <td>v{u.tokenVersion}</td>
                  <td>{u.mustChangePassword ? "YES" : "No"}</td>
                  <td>
                    <div className="row-actions">
                      <button
                        className="btn btn-warning btn-sm"
                        onClick={() => handleIncidentReset(u)}
                      >
                        Incident Reset PW
                      </button>
                      {String(u.accountStatus).toLowerCase() !== "active" && (
                        <button
                          className="btn btn-sm"
                          onClick={() => handleUserAction(u.userId, "unlock")}
                        >
                          Unlock
                        </button>
                      )}
                      {String(u.role).toLowerCase() !== "admin" &&
                        String(u.accountStatus).toLowerCase() === "active" && (
                          <button
                            className="btn btn-danger btn-sm"
                            onClick={() => handleUserAction(u.userId, "suspend")}
                          >
                            Suspend
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === "blocked" && (
        <div className="card table-wrap">
          {blockedIps.length === 0 ? (
            <p style={{ color: "var(--muted)" }}>No IPs currently blocked.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>IP Address</th>
                  <th>Reason</th>
                  <th>Blocked Until</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {blockedIps.map((b) => (
                  <tr key={b.blockId}>
                    <td className="mono">{b.ipAddress}</td>
                    <td>{b.reason}</td>
                    <td className="mono">
                      {b.blockedUntil ? new Date(b.blockedUntil).toLocaleString() : "Permanent"}
                    </td>
                    <td>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleUnblockIp(b.ipAddress)}
                      >
                        Unblock
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {activeTab === "problems" && (
        <div className="grid-2">
          <div className="card">
            <h3>Add Coding Problem</h3>
            <form onSubmit={handleCreateProblem}>
              <div className="field">
                <label>Title</label>
                <input
                  value={probTitle}
                  onChange={(e) => setProbTitle(e.target.value)}
                  placeholder="e.g. Two Sum"
                  required
                />
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <div className="field" style={{ flex: 1 }}>
                  <label>Difficulty</label>
                  <select
                    value={probDifficulty}
                    onChange={(e) => setProbDifficulty(e.target.value)}
                  >
                    <option value="EASY">EASY</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="HARD">HARD</option>
                  </select>
                </div>
                <div className="field" style={{ flex: 1 }}>
                  <label>Category</label>
                  <input
                    value={probCategory}
                    onChange={(e) => setProbCategory(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="field">
                <label>Description</label>
                <input
                  value={probDesc}
                  onChange={(e) => setProbDesc(e.target.value)}
                  placeholder="Problem statement..."
                  required
                />
              </div>
              <div className="field">
                <label>Starter Code</label>
                <textarea
                  className="code-editor"
                  rows={4}
                  value={probStarter}
                  onChange={(e) => setProbStarter(e.target.value)}
                />
              </div>
              <button className="btn btn-sm" type="submit">
                Create Problem
              </button>
            </form>
          </div>
          <div className="card table-wrap">
            <h3>Existing Problems ({problems.length})</h3>
            {problems.length === 0 ? (
              <p style={{ color: "var(--muted)" }}>No problems created yet.</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Title</th>
                    <th>Difficulty</th>
                    <th>Category</th>
                  </tr>
                </thead>
                <tbody>
                  {problems.map((p) => (
                    <tr key={p.problemId}>
                      <td className="mono">#{p.problemId}</td>
                      <td>{p.title}</td>
                      <td>
                        <span className={`badge diff-${p.difficulty}`}>{p.difficulty}</span>
                      </td>
                      <td>{p.category}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {activeTab === "emails" && (
        <div className="card table-wrap">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <span style={{ color: "var(--muted)", fontSize: "0.82rem" }}>
              Configure <span className="mono">SMTP_HOST / SMTP_USER / SMTP_PASS</span> in <span className="mono">backend/.env</span> for live inbox delivery.
            </span>
            <button className="btn btn-sm" onClick={handleTestEmail}>
              Send Test Alert Email
            </button>
          </div>
          {recentEmails.length === 0 ? (
            <p style={{ color: "var(--muted)" }}>No alert emails dispatched in this session.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Category</th>
                  <th>Recipient</th>
                  <th>Subject</th>
                  <th>SMTP</th>
                  <th>Preview</th>
                </tr>
              </thead>
              <tbody>
                {recentEmails.map((m) => (
                  <tr key={m.id}>
                    <td className="mono">{new Date(m.timestamp).toLocaleTimeString()}</td>
                    <td>{m.category}</td>
                    <td className="mono">{m.to}</td>
                    <td>{m.subject}</td>
                    <td>
                      <span className={`badge ${m.deliveredViaSmtp ? "status-active" : "sev-MEDIUM"}`}>
                        {m.deliveredViaSmtp ? "SENT" : "SIMULATED"}
                      </span>
                    </td>
                    <td>{m.preview}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {activeTab === "audit" && (
        <div className="card table-wrap">
          {auditLogs.length === 0 ? (
            <p style={{ color: "var(--muted)" }}>No admin containment actions logged yet.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Action</th>
                  <th>Admin</th>
                  <th>Target User</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.map((a) => (
                  <tr key={a.auditId}>
                    <td className="mono">{new Date(a.createdAt).toLocaleTimeString()}</td>
                    <td className="mono">{a.actionType}</td>
                    <td>{a.adminName || "-"}</td>
                    <td>{a.targetName || "-"}</td>
                    <td>{a.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
