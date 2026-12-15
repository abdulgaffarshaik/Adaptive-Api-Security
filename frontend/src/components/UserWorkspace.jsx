import { useCallback, useEffect, useState } from "react";
import { API_BASE, apiRequest } from "../api";

export default function UserWorkspace({
  token,
  user,
  routeUsername,
  routeTab,
  onNavigate,
  onSessionTerminated,
}) {
  const activeUsername = routeUsername || user.username;
  const [activeTab, setActiveTab] = useState(routeTab || "solve");

  useEffect(() => {
    if (routeTab) setActiveTab(routeTab);
  }, [routeTab]);

  const [workspaceError, setWorkspaceError] = useState("");
  const [profile, setProfile] = useState(null);
  const [fullName, setFullName] = useState("");
  const [bio, setBio] = useState("");
  const [profileMsg, setProfileMsg] = useState("");

  const [problems, setProblems] = useState([]);
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState("ALL");
  const [selectedProblem, setSelectedProblem] = useState(null);

  const [language, setLanguage] = useState("javascript");
  const [code, setCode] = useState("");
  const [notes, setNotes] = useState("");
  const [submitMsg, setSubmitMsg] = useState(null);

  const [submissions, setSubmissions] = useState([]);
  const [inbox, setInbox] = useState([]);
  const [liveWarning, setLiveWarning] = useState(null);
  const [curPw, setCurPw] = useState("");
  const [nextPw, setNextPw] = useState("");
  const [pwMsg, setPwMsg] = useState(null);

  // Instant SSE listener for session termination, attack warnings, and new company emails
  useEffect(() => {
    const es = new EventSource(
      `${API_BASE}/auth/stream?token=${encodeURIComponent(token)}`
    );
    es.addEventListener("session_terminated", (e) => {
      try {
        const payload = JSON.parse(e.data);
        onSessionTerminated(
          payload.message || "Your session was terminated by security admin."
        );
      } catch {
        onSessionTerminated("Your session was terminated by security admin.");
      }
    });
    es.addEventListener("security_warning", (e) => {
      try {
        const payload = JSON.parse(e.data);
        setLiveWarning(payload);
      } catch {
        // ignore
      }
    });
    es.addEventListener("new_mail", (e) => {
      try {
        const mail = JSON.parse(e.data);
        setInbox((prev) => [mail, ...prev]);
      } catch {
        // ignore
      }
    });
    return () => es.close();
  }, [token, onSessionTerminated]);

  const loadWorkspace = useCallback(async () => {
    setWorkspaceError("");
    const [profRes, subRes] = await Promise.all([
      apiRequest(`/u/${encodeURIComponent(activeUsername)}/profile`, {
        token,
        onSessionTerminated,
      }),
      apiRequest(`/u/${encodeURIComponent(activeUsername)}/submissions`, {
        token,
        onSessionTerminated,
      }),
    ]);

    if (!profRes.ok) {
      setProfile(null);
      setSubmissions([]);
      setWorkspaceError(
        `HTTP ${profRes.status} (${profRes.data.code || "BLOCKED"}): ${
          profRes.data.message || "Access denied."
        }`
      );
      return;
    }

    if (profRes.data.workspace) {
      setProfile(profRes.data.workspace);
      setFullName(profRes.data.workspace.fullName || "");
      setBio(profRes.data.workspace.bio || "");
    }
    if (subRes.ok) {
      setSubmissions(subRes.data.submissions || []);
    }
  }, [activeUsername, token, onSessionTerminated]);

  const loadProblems = useCallback(async () => {
    const qs = new URLSearchParams();
    if (search.trim()) qs.set("search", search.trim());
    if (difficulty !== "ALL") qs.set("difficulty", difficulty);

    const res = await apiRequest(`/problems?${qs.toString()}`, {
      token,
      onSessionTerminated,
    });
    if (res.ok) {
      const list = res.data.problems || [];
      setProblems(list);
      if (list.length > 0 && !selectedProblem) {
        setSelectedProblem(list[0]);
        setCode(list[0].starterCode || "// Write your solution here");
      }
    } else if (res.status === 403) {
      setWorkspaceError(
        `HTTP ${res.status} (${res.data.code || "BLOCKED"}): ${res.data.message}`
      );
    }
  }, [token, search, difficulty, onSessionTerminated, selectedProblem]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const loadInbox = useCallback(async () => {
    const res = await apiRequest("/mail/inbox", { token, onSessionTerminated });
    if (res.ok) setInbox(res.data.emails || []);
  }, [token, onSessionTerminated]);

  useEffect(() => {
    loadInbox();
  }, [loadInbox]);

  const handleMarkMailRead = async (mailId) => {
    const res = await apiRequest(`/mail/${mailId}/read`, {
      method: "PATCH",
      token,
      onSessionTerminated,
    });
    if (res.ok) {
      setInbox((prev) =>
        prev.map((m) => (m.mailId === mailId ? { ...m, isRead: true } : m))
      );
    }
  };

  useEffect(() => {
    loadProblems();
  }, [loadProblems]);

  const handleSelectProblem = (p) => {
    setSelectedProblem(p);
    setCode(p.starterCode || "// Write your solution here");
    setSubmitMsg(null);
  };

  const handleSubmitSolution = async (e) => {
    e.preventDefault();
    if (!selectedProblem) return;
    setSubmitMsg(null);

    const res = await apiRequest(
      `/u/${encodeURIComponent(activeUsername)}/submissions`,
      {
        method: "POST",
        token,
        body: {
          problemId: selectedProblem.problemId,
          language,
          code,
          status: "ACCEPTED",
          notes,
        },
        onSessionTerminated,
      }
    );

    if (res.ok) {
      setSubmitMsg({
        ok: true,
        text: `Accepted! Submission #${res.data.submissionId} saved.`,
      });
      setNotes("");
      loadWorkspace();
    } else {
      setSubmitMsg({
        ok: false,
        text: `HTTP ${res.status} (${res.data.code || "ERROR"}): ${res.data.message}`,
      });
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setProfileMsg("");
    const res = await apiRequest(
      `/u/${encodeURIComponent(activeUsername)}/profile`,
      {
        method: "PUT",
        token,
        body: { fullName, bio },
        onSessionTerminated,
      }
    );
    setProfileMsg(
      res.ok
        ? "Profile updated."
        : `HTTP ${res.status} (${res.data.code || "BLOCKED"}): ${res.data.message}`
    );
    if (res.ok) loadWorkspace();
  };

  const handleRotatePassword = async (e) => {
    e.preventDefault();
    setPwMsg(null);
    const res = await apiRequest("/auth/change-password", {
      method: "POST",
      token,
      body: { currentPassword: curPw, newPassword: nextPw },
      onSessionTerminated,
    });
    if (res.ok) {
      localStorage.setItem("auth_token", res.data.token);
      setCurPw("");
      setNextPw("");
      setLiveWarning(null);
      setPwMsg({ ok: true, text: "Password rotated successfully. Your session is secured." });
    } else {
      setPwMsg({ ok: false, text: res.data.message || "Failed to rotate password." });
    }
  };

  return (
    <div>
      <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <div style={{ fontSize: "0.72rem", color: "var(--muted)", letterSpacing: "0.05em" }}>
            ACTIVE WORKSPACE URL
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className="mono" style={{ fontSize: "0.98rem", fontWeight: 700 }}>
              /u/{activeUsername}
            </span>
            <span className="live-pill online">● SESSION PROTECTED</span>
          </div>
        </div>
        {activeUsername.toLowerCase() !== user.username.toLowerCase() && (
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => onNavigate(`/u/${user.username}`)}
          >
            Return to My Workspace (/u/{user.username})
          </button>
        )}
      </div>

      {liveWarning && (
        <div className="alert alert-warning" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div>
            <strong>Live Security Notice:</strong> {liveWarning.message}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="btn btn-warning btn-sm"
              onClick={() => {
                setActiveTab("profile");
                onNavigate(`/u/${user.username}/profile`);
              }}
            >
              Rotate Password Now
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setLiveWarning(null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {workspaceError && (
        <div className="alert alert-error">
          <strong>Security Enforcement Triggered:</strong> {workspaceError}
        </div>
      )}

      <div className="tabs">
        {[
          ["solve", "Solve Problems", `/u/${activeUsername}`],
          ["submissions", `Submissions (${submissions.length})`, `/u/${activeUsername}/submissions`],
          ["inbox", `Company Mail (${inbox.filter((m) => !m.isRead).length} unread)`, `/u/${activeUsername}/inbox`],
          ["profile", "My Profile", `/u/${activeUsername}/profile`],
        ].map(([tab, label, path]) => (
          <button
            key={tab}
            type="button"
            className={`tab-btn ${activeTab === tab ? "active" : ""}`}
            onClick={() => {
              setActiveTab(tab);
              onNavigate(path);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {activeTab === "solve" && (
        <div className="split-pane">
          <div className="card">
            <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search problems..."
                style={{
                  flex: 1,
                  padding: "8px 10px",
                  borderRadius: 8,
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                  color: "var(--text)",
                }}
              />
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
                style={{
                  padding: "8px 10px",
                  borderRadius: 8,
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                  color: "var(--text)",
                }}
              >
                <option value="ALL">All</option>
                <option value="EASY">EASY</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="HARD">HARD</option>
              </select>
            </div>

            {problems.length === 0 ? (
              <p style={{ color: "var(--muted)", fontSize: "0.85rem" }}>
                No coding problems available yet. Ask Admin to add problems from the
                Admin SOC Dashboard.
              </p>
            ) : (
              <div className="problem-list">
                {problems.map((p) => (
                  <button
                    key={p.problemId}
                    type="button"
                    className={`problem-item ${
                      selectedProblem?.problemId === p.problemId ? "selected" : ""
                    }`}
                    onClick={() => handleSelectProblem(p)}
                  >
                    <div>
                      <div style={{ fontWeight: 600 }}>
                        #{p.problemId}. {p.title}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                        {p.category}
                      </div>
                    </div>
                    <span className={`badge diff-${p.difficulty}`}>{p.difficulty}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            {selectedProblem ? (
              <form onSubmit={handleSubmitSolution}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <h3 style={{ margin: 0 }}>
                    #{selectedProblem.problemId}. {selectedProblem.title}
                  </h3>
                  <span className={`badge diff-${selectedProblem.difficulty}`}>
                    {selectedProblem.difficulty}
                  </span>
                </div>
                <p style={{ color: "var(--muted)", fontSize: "0.88rem", marginTop: 4 }}>
                  {selectedProblem.description}
                </p>

                <div style={{ display: "flex", gap: 10, marginBottom: 10 }}>
                  <div className="field" style={{ width: 160, marginBottom: 0 }}>
                    <label>Language</label>
                    <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                      <option value="javascript">JavaScript</option>
                      <option value="python">Python</option>
                      <option value="java">Java</option>
                      <option value="cpp">C++</option>
                    </select>
                  </div>
                  <div className="field" style={{ flex: 1, marginBottom: 0 }}>
                    <label>Submission Notes (optional)</label>
                    <input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="e.g. O(n) hash map solution"
                    />
                  </div>
                </div>

                <div className="field">
                  <label>Solution Code</label>
                  <textarea
                    className="code-editor"
                    rows={9}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    required
                  />
                </div>

                {submitMsg && (
                  <div
                    className={`alert ${submitMsg.ok ? "alert-success" : "alert-error"}`}
                  >
                    {submitMsg.text}
                  </div>
                )}

                <button className="btn" type="submit">
                  Submit Solution
                </button>
              </form>
            ) : (
              <p style={{ color: "var(--muted)" }}>Select a problem to start coding.</p>
            )}
          </div>
        </div>
      )}

      {activeTab === "submissions" && (
        <div className="card table-wrap">
          {submissions.length === 0 ? (
            <p style={{ color: "var(--muted)" }}>No submissions yet.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Problem</th>
                  <th>Language</th>
                  <th>Status</th>
                  <th>Notes</th>
                  <th>Submitted</th>
                </tr>
              </thead>
              <tbody>
                {submissions.map((s) => (
                  <tr key={s.submissionId}>
                    <td className="mono">#{s.submissionId}</td>
                    <td>{s.problemTitle || `Problem #${s.problemId}`}</td>
                    <td className="mono">{s.language}</td>
                    <td>
                      <span className="badge status-active">{s.status}</span>
                    </td>
                    <td>{s.notes || "-"}</td>
                    <td className="mono">{new Date(s.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {activeTab === "inbox" && (
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <h3 style={{ margin: 0 }}>SomeCode Company Mail ({user.email || user.username})</h3>
            <button className="btn btn-secondary btn-sm" onClick={loadInbox}>
              Refresh Inbox
            </button>
          </div>
          {inbox.length === 0 ? (
            <p style={{ color: "var(--muted)" }}>Your company inbox is empty.</p>
          ) : (
            inbox.map((m) => (
              <div key={m.mailId || m.id} className={`mail-item ${!m.isRead ? "unread" : ""}`}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                  <div>
                    <strong>{m.subject}</strong>
                    <div className="mono" style={{ color: "var(--muted)", marginTop: 2 }}>
                      From: {m.sender} • {new Date(m.createdAt || m.timestamp).toLocaleString()}
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span className="pill">{m.category}</span>
                    {!m.isRead && m.mailId && (
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleMarkMailRead(m.mailId)}
                      >
                        Mark Read
                      </button>
                    )}
                  </div>
                </div>
                <pre
                  style={{
                    margin: "10px 0 0",
                    whiteSpace: "pre-wrap",
                    fontFamily: "inherit",
                    fontSize: "0.85rem",
                    color: "var(--text)",
                    lineHeight: 1.5,
                  }}
                >
                  {m.body || m.preview}
                </pre>
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === "profile" && (
        <div className="grid-2">
          <div className="card">
            <h3>Workspace Profile (/u/{activeUsername})</h3>
            {profileMsg && <div className="alert alert-warning">{profileMsg}</div>}
            {profile ? (
              <form onSubmit={handleSaveProfile}>
                <div className="field">
                  <label>Username</label>
                  <input value={profile.username} disabled />
                </div>
                <div className="field">
                  <label>Full Name</label>
                  <input
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label>Bio</label>
                  <input value={bio} onChange={(e) => setBio(e.target.value)} />
                </div>
                <button className="btn btn-sm" type="submit">
                  Save Profile
                </button>
              </form>
            ) : (
              <p style={{ color: "var(--muted)" }}>Profile unavailable.</p>
            )}
          </div>

          <div className="card">
            <h3>Rotate Account Password</h3>
            <p style={{ color: "var(--muted)", fontSize: "0.82rem", marginTop: 0 }}>
              Change your password anytime without interrupting your workspace.
            </p>
            {pwMsg && (
              <div className={`alert ${pwMsg.ok ? "alert-success" : "alert-error"}`}>
                {pwMsg.text}
              </div>
            )}
            <form onSubmit={handleRotatePassword}>
              <div className="field">
                <label>Current Password</label>
                <input
                  type="password"
                  value={curPw}
                  onChange={(e) => setCurPw(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>New Strong Password</label>
                <input
                  type="password"
                  value={nextPw}
                  onChange={(e) => setNextPw(e.target.value)}
                  placeholder="12+ chars (A-Z, a-z, 0-9, symbol)"
                  required
                />
              </div>
              <button className="btn btn-sm" type="submit">
                Update Password
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
