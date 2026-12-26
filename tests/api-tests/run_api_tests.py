import json
import time
import urllib.error
import urllib.request

BASE_URL = "http://localhost:5000/api"


def request(method, path, body=None, token=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(f"{BASE_URL}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode("utf-8"))


def main():
    passed = 0

    def check(name, cond, detail=""):
        nonlocal passed
        if not cond:
            raise AssertionError(f"FAILED [{name}]: {detail}")
        passed += 1
        print(f"PASS: {name}")

    st, res = request("GET", "/health")
    check("Health endpoint", st == 200 and res.get("success") is True, res)

    suffix = int(time.time())
    email = f"apitest_{suffix}@example.com"
    pw = "StrongTestPass@2026"

    username = f"apitest_{suffix}"
    st, res = request("POST", "/users", {"username": username, "email": email, "password": pw})
    check("User registration", st == 201 and "userId" in res, res)
    uid = res["userId"]

    st, _ = request("POST", "/users", {"username": username, "email": email, "password": pw})
    check("Duplicate user rejected (409)", st == 409)

    st, login = request("POST", "/auth/login", {"email": email, "password": pw})
    check("User login", st == 200 and "token" in login, login)
    token = login["token"]

    st, me = request("GET", "/auth/me", token=token)
    check("Fetch /auth/me", st == 200 and me["user"]["userId"] == uid, me)

    st, prof = request("GET", f"/profiles/{uid}", token=token)
    check("Fetch own profile", st == 200 and prof["profile"]["userId"] == uid, prof)

    st, upd = request("PUT", f"/profiles/{uid}", {"fullName": "API Test User", "bio": "Verified"}, token=token)
    check("Update own profile", st == 200 and upd.get("success") is True, upd)

    st, rec = request(
        "POST",
        "/records",
        {"title": "Test Note", "category": "SECURITY", "content": "Confidential", "sensitivity": "INTERNAL"},
        token=token,
    )
    check("Create API record", st == 201 and "recordId" in rec, rec)
    rid = rec["recordId"]

    st, lst = request("GET", "/records?search=Test", token=token)
    check("Search API records", st == 200 and any(r["recordId"] == rid for r in lst.get("records", [])), lst)

    st, dlt = request("DELETE", f"/records/{rid}", token=token)
    check("Delete API record", st == 200 and dlt.get("success") is True, dlt)

    st, probs = request("GET", "/problems", token=token)
    prob_list = probs.get("problems", [])
    check("List AlgoForge coding problems (>=8)", st == 200 and len(prob_list) >= 8, probs)

    two_sum = next((p for p in prob_list if p.get("slug") == "two-sum"), prob_list[0])
    st, run_res = request(
        "POST",
        f"/problems/{two_sum['problemId']}/run",
        {
            "language": "javascript",
            "code": "function twoSum(nums, target) { const m = new Map(); for (let i = 0; i < nums.length; i++) { const d = target - nums[i]; if (m.has(d)) return [m.get(d), i]; m.set(nums[i], i); } return []; }",
        },
        token=token,
    )
    check("Run Two Sum JS solution (ACCEPTED)", st == 200 and run_res.get("status") == "ACCEPTED", run_res)

    st, sub_res = request(
        "POST",
        f"/u/{username}/submissions",
        {
            "problemId": two_sum["problemId"],
            "language": "javascript",
            "code": "function twoSum(nums, target) { return [0, 1]; }",
            "status": "ACCEPTED",
        },
        token=token,
    )
    check("Create coding submission", st == 201 and sub_res.get("success") is True, sub_res)

    st, inbox_res = request("GET", "/mail/inbox", token=token)
    check("Fetch Company Mail inbox", st == 200 and "emails" in inbox_res, inbox_res)

    print(f"\nAll {passed} functional API tests passed.")


if __name__ == "__main__":
    main()
