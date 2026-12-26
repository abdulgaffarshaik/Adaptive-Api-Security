import json
import statistics
import time
import urllib.request

BASE_URL = "http://localhost:5000/api"


def timed_get(path, token=None):
    headers = {}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(f"{BASE_URL}{path}", headers=headers, method="GET")
    t0 = time.perf_counter()
    with urllib.request.urlopen(req, timeout=10) as resp:
        resp.read()
    return (time.perf_counter() - t0) * 1000.0


def main():
    login_req = urllib.request.Request(
        f"{BASE_URL}/auth/login",
        data=json.dumps({"email": "admin@security.local", "password": "AdminSecurity@2026"}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(login_req, timeout=10) as resp:
        token = json.loads(resp.read().decode("utf-8"))["token"]

    samples = [timed_get("/records", token=token) for _ in range(30)]
    samples_sorted = sorted(samples)
    p95 = samples_sorted[int(0.95 * len(samples_sorted)) - 1]

    print(f"Authenticated /api/records (30 requests):")
    print(f"  Min : {min(samples):.2f} ms")
    print(f"  Avg : {statistics.mean(samples):.2f} ms")
    print(f"  P95 : {p95:.2f} ms")
    print(f"  Max : {max(samples):.2f} ms")


if __name__ == "__main__":
    main()
