export const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

export async function apiRequest(path, { method = "GET", body, token, onSessionTerminated } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));

  if (
    res.status === 401 &&
    (data.code === "SESSION_TERMINATED" || data.code === "ACCOUNT_INACTIVE") &&
    onSessionTerminated
  ) {
    onSessionTerminated(data.message || "Your session was terminated.");
  }

  return { ok: res.ok, status: res.status, data };
}
