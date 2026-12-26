import json
import time
import urllib.error
import urllib.parse
import urllib.request

BASE_URL = "http://localhost:5000/api"


def request(method, path, body=None, token=None, xff=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if xff:
        headers["X-Forwarded-For"] = xff
    req = urllib.request.Request(f"{BASE_URL}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode("utf-8"))


def main():
    print("1. Health check...")
    status, data = request("GET", "/health")
    print(f"   -> {status}: {data}")

    print("\n2. Registering temporary demo victim user...")
    suffix = int(time.time())
    victim_email = f"victim_{suffix}@example.com"
    status, reg = request(
        "POST",
        "/users",
        {"username": f"victim_{suffix}", "email": victim_email, "password": "VictimStrongPassword@123"},
    )
    print(f"   -> Register status={status}, userId={reg.get('userId')}")
    victim_id = reg["userId"]

    print("\n3. Logging in victim user...")
    status, login = request(
        "POST",
        "/auth/login",
        {"email": victim_email, "password": "VictimStrongPassword@123"},
    )
    victim_token = login["token"]
    print(f"   -> Victim login status={status}")

    attacker_ip = f"198.51.100.{suffix % 200 + 10}"

    print("\n4. Simulating SQL Injection probe...")
    sqli_q = urllib.parse.quote("' OR 1=1--")
    status, sqli = request("GET", f"/profiles/1?q={sqli_q}", token=victim_token, xff=attacker_ip)
    print(f"   -> SQLi status={status}, response={sqli}")

    print("\n5. Simulating BOLA attempt (victim trying to read userId=1 profile)...")
    status, bola = request("GET", "/profiles/1", token=victim_token, xff=attacker_ip)
    print(f"   -> BOLA status={status}, response={bola}")

    print("\n6. Simulating XSS probe (pushes adaptive risk score >= 80 -> auto IP block)...")
    xss_q = urllib.parse.quote("<script>alert(1)</script>")
    status, xss = request("GET", f"/profiles/1?q={xss_q}", token=victim_token, xff=attacker_ip)
    print(f"   -> XSS status={status}, response={xss}")

    print("\n7. Verifying Adaptive Risk Auto-Block on subsequent request from attacker IP...")
    status, blk = request("GET", "/profiles/1", token=victim_token, xff=attacker_ip)
    print(f"   -> Blocked check status={status}, response={blk}")

    print("\n8. Logging in Admin and triggering Incident Password Reset + Session Termination on victim...")
    _, admin_login = request(
        "POST",
        "/auth/login",
        {"email": "admin@security.local", "password": "AdminSecurity@2026"},
    )
    admin_token = admin_login["token"]

    status, reset_res = request(
        "POST",
        f"/admin/users/{victim_id}/incident-reset",
        {"attackType": "Brute-Force & BOLA Demo"},
        token=admin_token,
    )
    print(f"   -> Incident reset status={status}, tempPassword={reset_res.get('temporaryPassword')}")

    print("\n9. Verifying victim's old active JWT is IMMEDIATELY terminated...")
    status, me_res = request("GET", "/auth/me", token=victim_token, xff=f"198.51.100.{(suffix + 5) % 200 + 10}")
    print(f"   -> Old token check status={status}, response={me_res}")

    print("\n10. Simulating Mass Assignment attempt (role=admin on registration)...")
    mass_ip = f"198.51.100.{(suffix + 1) % 200 + 10}"
    status, mass_res = request(
        "POST",
        "/users",
        {"username": f"mass_{suffix}", "email": f"mass_{suffix}@example.com", "password": "StrongPassword@123", "role": "admin"},
        xff=mass_ip,
    )
    print(f"   -> Mass Assignment status={status}, response={mass_res}")

    print("\n11. Simulating BFLA privilege escalation (normal user calling admin POST /problems)...")
    bfla_ip = f"198.51.100.{(suffix + 2) % 200 + 10}"
    bfla_email = f"bfla_{suffix}@example.com"
    request("POST", "/users", {"username": f"bfla_{suffix}", "email": bfla_email, "password": "StrongPassword@123"}, xff=bfla_ip)
    _, bfla_login = request("POST", "/auth/login", {"email": bfla_email, "password": "StrongPassword@123"}, xff=bfla_ip)
    status, bfla_res = request(
        "POST",
        "/problems",
        {"title": "Illegal Problem", "description": "Unauthorized"},
        token=bfla_login["token"],
        xff=bfla_ip,
    )
    print(f"   -> BFLA status={status}, response={bfla_res}")

    print("\n12. Simulating Splunk SIEM Webhook mitigation...")
    webhook_ip = f"203.0.113.{(suffix + 3) % 200 + 10}"
    status, wh_res = request(
        "POST",
        "/integrations/splunk-alert",
        {"search_name": "Adaptive API Critical Threat Alert", "result": {"sourceIp": webhook_ip, "targetEmail": victim_email}},
    )
    print(f"   -> Splunk Webhook status={status}, response={wh_res}")

    print("\n13. Simulating Brute-Force (5 wrong passwords) on victim account...")
    bf_ip = f"203.0.113.{suffix % 200 + 10}"
    for i in range(1, 6):
        st, bf = request(
            "POST",
            "/auth/login",
            {"email": victim_email, "password": "WrongPassword123"},
            xff=bf_ip,
        )
        print(f"   -> Attempt {i}: status={st}, code={bf.get('code')}")

    print("\nAttack simulation completed! Check the React Admin Dashboard or backend/logs/security.log.")


if __name__ == "__main__":
    main()
