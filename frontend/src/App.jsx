import { useCallback, useEffect, useState } from "react";
import { apiRequest } from "./api";
import { isFirebaseConfigured, signInWithFirebaseGoogle } from "./firebase";
import UserWorkspace from "./components/UserWorkspace";
import AdminSocDashboard from "./components/AdminSocDashboard";
import "./App.css";

const THEMES = [
  { id: "midnight", label: "Midnight" },
  { id: "emerald", label: "Emerald" },
  { id: "crimson", label: "Crimson" },
  { id: "light", label: "Daylight" },
];

function LandingPage({ onOpenAuth }) {
  return (
    <div>
      <section className="landing-hero">
        <div className="hero-copy">
          <span className="hero-badge">Interactive Developer Coding Platform</span>
          <h2>Master Algorithms. Build Faster. Code Together.</h2>
          <p>
            AlgoForge gives engineers a clean, distraction-free workspace to practice
            data structures, submit multi-language solutions, and track progress
            across curated interview tracks.
          </p>
          <div className="hero-cta">
            <button className="btn btn-lg" onClick={() => onOpenAuth("register")}>
              Start Coding Free
            </button>
            <button
              className="btn btn-secondary btn-lg"
              onClick={() => onOpenAuth("login")}
            >
              Sign In to Workspace
            </button>
          </div>
        </div>

        <div className="code-preview-card">
          <div className="code-preview-head">
            <div className="dots">
              <span className="dot" style={{ background: "#ef4444" }} />
              <span className="dot" style={{ background: "#f59e0b" }} />
              <span className="dot" style={{ background: "#10b981" }} />
            </div>
            <span className="mono">two-sum.js • Accepted (14ms)</span>
          </div>
          <pre className="code-preview-body">{`function twoSum(nums, target) {
  const seen = new Map();
  for (let i = 0; i < nums.length; i++) {
    const need = target - nums[i];
    if (seen.has(need)) return [seen.get(need), i];
    seen.set(nums[i], i);
  }
}

// Test Case 1: nums = [2,7,11,15], target = 9 -> [0, 1] ✓`}</pre>
        </div>
      </section>

      <section className="defense-grid" style={{ marginBottom: 24 }}>
        <div className="kpi-card">
          <div className="kpi-label">Supported Languages</div>
          <div className="kpi-value">JS / Py / Java / C++</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Difficulty Tracks</div>
          <div className="kpi-value">Easy • Med • Hard</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Workspace</div>
          <div className="kpi-value">Personal IDE</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Notifications</div>
          <div className="kpi-value">Company Mail</div>
        </div>
      </section>

      <section className="defense-grid">
        <div className="defense-card">
          <h4>Arrays &amp; Hashing</h4>
          <p>
            Build rock-solid fundamentals with two-pointer, sliding window, and
            frequency-map challenges.
          </p>
        </div>
        <div className="defense-card">
          <h4>Trees &amp; Graphs</h4>
          <p>
            Practice BFS, DFS, topological sort, and shortest-path algorithms with
            clean submission history.
          </p>
        </div>
        <div className="defense-card">
          <h4>Dynamic Programming</h4>
          <p>
            Break down complex optimization problems into memoized subproblems step
            by step.
          </p>
        </div>
        <div className="defense-card">
          <h4>Developer Inbox</h4>
          <p>
            Receive instant account notifications, submission updates, and security
            advisories inside your workspace.
          </p>
        </div>
      </section>
    </div>
  );
}

function AuthView({
  initialMode,
  onLoginSuccess,
  securityBanner,
  clearBanner,
  onNavigate,
}) {
  const [mode, setMode] = useState(initialMode || "login"); // login | register | forgot
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [forgotStep, setForgotStep] = useState(1);
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);

  const handleFirebaseGoogleLogin = async () => {
    setError("");
    setLoading(true);
    try {
      const idToken = await signInWithFirebaseGoogle();
      const res = await apiRequest("/auth/firebase", {
        method: "POST",
        body: { idToken },
      });
      if (!res.ok) {
        setError(res.data.message || "Firebase Google Sign-In failed.");
        return;
      }
      onLoginSuccess(res.data.token, res.data.user);
    } catch (err) {
      setError(err?.message || "Firebase Google Sign-In failed.");
    } finally {
      setLoading(false);
    }
  };

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError("");
    setNotice("");
    if (nextMode === "login") onNavigate("/login");
    else if (nextMode === "register") onNavigate("/register");
    else if (nextMode === "forgot") onNavigate("/forgot-password");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    clearBanner();
    setLoading(true);

    try {
      if (mode === "login") {
        const res = await apiRequest("/auth/login", {
          method: "POST",
          body: { email, password },
        });
        if (!res.ok) {
          setError(res.data.message || "Login failed.");
          return;
        }
        onLoginSuccess(res.data.token, res.data.user);
      } else if (mode === "register") {
        const res = await apiRequest("/auth/register", {
          method: "POST",
          body: { username, email, password },
        });
        if (!res.ok) {
          setError(res.data.message || "Registration failed.");
          return;
        }
        setNotice("Account created! Please sign in with your credentials.");
        setMode("login");
        onNavigate("/login");
        setPassword("");
      } else if (mode === "forgot") {
        if (forgotStep === 1) {
          if (newPassword !== confirmPassword) {
            setError("New password and confirm password do not match.");
            setLoading(false);
            return;
          }
          const res = await apiRequest("/auth/forgot-password", {
            method: "POST",
            body: { email, newPassword, confirmPassword },
          });
          if (!res.ok) {
            setError(res.data.message || "Could not send verification code.");
            return;
          }
          setNotice(res.data.message);
          setForgotStep(2);
        } else {
          const res = await apiRequest("/auth/reset-password", {
            method: "POST",
            body: { email, resetCode },
          });
          if (!res.ok) {
            setError(res.data.message || "Failed to verify code.");
            return;
          }
          setNotice(res.data.message);
          setMode("login");
          onNavigate("/login");
          setForgotStep(1);
          setResetCode("");
          setNewPassword("");
          setConfirmPassword("");
        }
      }
    } catch (err) {
      setError(
        err?.message === "Failed to fetch"
          ? "Cannot reach backend server. Ensure backend is running (or update VITE_API_URL on Render)."
          : err?.message || "Request failed. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <h2 style={{ margin: 0, fontSize: "1.3rem" }}>
            {mode === "login"
              ? "Sign In"
              : mode === "register"
                ? "Create Account"
                : "Reset Password"}
          </h2>
          <button type="button" className="link-btn" onClick={() => onNavigate("/")}>
            ← Home
          </button>
        </div>
        <p style={{ color: "var(--muted)", fontSize: "0.84rem", margin: "0 0 18px" }}>
          {mode === "login"
            ? "Access your AlgoForge workspace or security console."
            : mode === "register"
              ? "Join AlgoForge with a strong, policy-compliant password."
              : "Recover your account with a 6-digit verification code."}
        </p>

        {securityBanner && <div className="alert alert-warning">{securityBanner}</div>}
        {error && <div className="alert alert-error">{error}</div>}
        {notice && <div className="alert alert-success">{notice}</div>}

        {mode !== "forgot" && (
          <div className="tabs">
            <button
              type="button"
              className={`tab-btn ${mode === "login" ? "active" : ""}`}
              onClick={() => switchMode("login")}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`tab-btn ${mode === "register" ? "active" : ""}`}
              onClick={() => switchMode("register")}
            >
              Register
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {mode === "register" && (
            <div className="field">
              <label>Username</label>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. user104"
                required
              />
            </div>
          )}

          <div className="field">
            <label>Email Address</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              required
            />
          </div>

          {mode !== "forgot" && (
            <div className="field">
              <label>Password</label>
              <div className="input-row">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    mode === "register"
                      ? "12+ chars (A-Z, a-z, 0-9, symbol)"
                      : "Enter your password"
                  }
                  required
                />
                <button
                  type="button"
                  className="toggle-pw"
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>
          )}

          {mode === "forgot" && forgotStep === 1 && (
            <>
              <div className="field">
                <label>New Strong Password</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="12+ chars (A-Z, a-z, 0-9, symbol)"
                  required
                />
              </div>
              <div className="field">
                <label>Confirm New Password</label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  required
                />
              </div>
            </>
          )}

          {mode === "forgot" && forgotStep === 2 && (
            <div className="field">
              <label>6-Digit Email Verification Code (2FA)</label>
              <input
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                placeholder="Enter 6-digit code from email"
                required
              />
            </div>
          )}

          <button className="btn" style={{ width: "100%", marginTop: 4 }} disabled={loading}>
            {loading
              ? "Processing..."
              : mode === "login"
                ? "Sign In"
                : mode === "register"
                  ? "Create Account"
                  : forgotStep === 1
                    ? "Send Verification Code"
                    : "Verify Code & Update Password"}
          </button>
        </form>

        {mode !== "forgot" && (
          <div style={{ marginTop: 14 }}>
            <div style={{ textAlign: "center", fontSize: "0.75rem", color: "var(--muted)", marginBottom: 10 }}>
              — OR —
            </div>
            {isFirebaseConfigured ? (
              <button
                type="button"
                className="btn btn-secondary"
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 10,
                }}
                disabled={loading}
                onClick={handleFirebaseGoogleLogin}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.9h5.5c-.24 1.26-.96 2.33-2.04 3.04l3.3 2.56c1.92-1.77 3.03-4.38 3.03-7.48 0-.72-.06-1.41-.19-2.02H12z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 22c2.75 0 5.06-.91 6.75-2.46l-3.3-2.56c-.91.61-2.08.98-3.45.98-2.65 0-4.9-1.79-5.7-4.2H2.89v2.64A10 10 0 0 0 12 22z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M6.3 13.76A5.99 5.99 0 0 1 5.98 12c0-.61.11-1.21.32-1.76V7.6H2.89A10 10 0 0 0 2 12c0 1.61.39 3.14 1.09 4.4l3.21-2.64z"
                  />
                  <path
                    fill="#4285F4"
                    d="M12 6.04c1.5 0 2.84.52 3.9 1.53l2.92-2.92C17.05 3 14.74 2 12 2A10 10 0 0 0 2.89 7.6l3.41 2.64c.8-2.41 3.05-4.2 5.7-4.2z"
                  />
                </svg>
                <span>Continue with Google</span>
              </button>
            ) : (
              <div
                style={{
                  textAlign: "center",
                  fontSize: "0.76rem",
                  color: "var(--muted)",
                  border: "1px dashed var(--border)",
                  borderRadius: 8,
                  padding: "8px 10px",
                }}
              >
                Add <span className="mono">VITE_FIREBASE_*</span> keys in <span className="mono">frontend/.env</span> to enable Firebase Google Sign-In.
              </div>
            )}
          </div>
        )}

        <div style={{ marginTop: 14, display: "flex", justifyContent: "space-between", fontSize: "0.8rem" }}>
          {mode === "login" ? (
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                setForgotStep(1);
                switchMode("forgot");
              }}
            >
              Forgot Password?
            </button>
          ) : mode === "forgot" ? (
            <button
              type="button"
              className="link-btn"
              onClick={() => switchMode("login")}
            >
              Back to Sign In
            </button>
          ) : (
            <span />
          )}
        </div>
      </div>
    </div>
  );
}

function ForcePasswordChangeView({ token, onPasswordChanged, onSessionTerminated }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await apiRequest("/auth/change-password", {
        method: "POST",
        token,
        body: { currentPassword, newPassword },
        onSessionTerminated,
      });
      if (!res.ok) {
        setError(res.data.message || "Failed to update password.");
        return;
      }
      onPasswordChanged(res.data.token, res.data.user);
    } catch (err) {
      setError(
        err?.message === "Failed to fetch"
          ? "Cannot reach backend server. Ensure backend is running (or update VITE_API_URL on Render)."
          : err?.message || "Request failed. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <h2>Password Change Required</h2>
        <div className="alert alert-warning">
          Your password was temporarily reset by the Security Administrator following a
          detected attack attempt. Set a new strong password (12+ chars, upper, lower,
          number, symbol) to continue.
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <form onSubmit={handleSubmit}>
          <div className="field">
            <label>Temporary Password</label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label>New Strong Password</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
          </div>
          <button className="btn" style={{ width: "100%" }} disabled={loading}>
            {loading ? "Updating..." : "Set New Password"}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem("ui_theme") || "midnight");
  const [token, setToken] = useState(() => localStorage.getItem("auth_token") || "");
  const [user, setUser] = useState(() => {
    const raw = localStorage.getItem("auth_user");
    return raw ? JSON.parse(raw) : null;
  });
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [securityBanner, setSecurityBanner] = useState("");

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("ui_theme", theme);
  }, [theme]);

  const navigate = useCallback((nextPath) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, "", nextPath);
      setPathname(nextPath);
    }
  }, []);

  const authMode =
    pathname === "/login"
      ? "login"
      : pathname === "/register"
        ? "register"
        : pathname === "/forgot-password"
          ? "forgot"
          : null;

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const handleLogout = useCallback(
    (bannerMessage = "") => {
      localStorage.removeItem("auth_token");
      localStorage.removeItem("auth_user");
      setToken("");
      setUser(null);
      if (bannerMessage) {
        setSecurityBanner(bannerMessage);
        navigate("/login");
      } else {
        navigate("/");
      }
    },
    [navigate]
  );

  const handleLoginSuccess = (newToken, newUser) => {
    localStorage.setItem("auth_token", newToken);
    localStorage.setItem("auth_user", JSON.stringify(newUser));
    setToken(newToken);
    setUser(newUser);
    setSecurityBanner("");

    if (String(newUser.role).toUpperCase() === "ADMIN") {
      navigate("/admin");
    } else {
      navigate(`/u/${newUser.username}`);
    }
  };

  const uMatch = pathname.match(/^\/u\/([^/]+)(?:\/(submissions|submission|profile|inbox))?/i);
  const routeUsername = uMatch ? decodeURIComponent(uMatch[1]) : user?.username;
  const rawSub = uMatch?.[2]?.toLowerCase();
  const routeTab =
    rawSub === "submissions" || rawSub === "submission"
      ? "submissions"
      : rawSub === "profile"
        ? "profile"
        : rawSub === "inbox"
          ? "inbox"
          : "solve";

  return (
    <div className="app-shell">
      <header className="topbar">
        <div
          className="brand-row"
          onClick={() => {
            if (!user) navigate("/");
          }}
        >
          <div className="brand-icon">AF</div>
          <div className="brand">
            <h1>AlgoForge</h1>
            <span>Interactive Coding &amp; Developer Workspace</span>
          </div>
        </div>

        <div className="topbar-actions">
          <div className="theme-pills" role="group" aria-label="Theme switcher">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`theme-pill ${theme === t.id ? "active" : ""}`}
                onClick={() => setTheme(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {user ? (
            <>
              <span className="pill">
                {user.username} ({String(user.role).toUpperCase()})
              </span>
              <button className="btn btn-secondary btn-sm" onClick={() => handleLogout("")}>
                Logout
              </button>
            </>
          ) : (
            <>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => navigate("/login")}
              >
                Login
              </button>
              <button className="btn btn-sm" onClick={() => navigate("/register")}>
                Register
              </button>
            </>
          )}
        </div>
      </header>

      {!token || !user ? (
        authMode ? (
          <AuthView
            key={authMode}
            initialMode={authMode}
            onLoginSuccess={handleLoginSuccess}
            securityBanner={securityBanner}
            clearBanner={() => setSecurityBanner("")}
            onNavigate={navigate}
          />
        ) : (
          <LandingPage onOpenAuth={(m) => navigate(`/${m}`)} />
        )
      ) : user.mustChangePassword ? (
        <ForcePasswordChangeView
          token={token}
          onPasswordChanged={handleLoginSuccess}
          onSessionTerminated={handleLogout}
        />
      ) : String(user.role).toUpperCase() === "ADMIN" ? (
        <AdminSocDashboard token={token} onSessionTerminated={handleLogout} />
      ) : (
        <UserWorkspace
          token={token}
          user={user}
          routeUsername={routeUsername}
          routeTab={routeTab}
          onNavigate={navigate}
          onSessionTerminated={handleLogout}
        />
      )}
    </div>
  );
}
