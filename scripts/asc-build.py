#!/usr/bin/env python3
"""Find the App Store Connect app for a bundle ID and pick the next build number.

Writes `app_id` and `version` to $GITHUB_OUTPUT. `app_id` is empty when no
App Store Connect record exists for the bundle ID.
"""
import base64
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

API = "https://api.appstoreconnect.apple.com/v1"


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def der_to_raw_rs(der: bytes, size: int = 32) -> bytes:
    if len(der) < 8 or der[0] != 0x30:
        raise ValueError("Invalid DER ECDSA signature")
    idx = 2
    if der[1] & 0x80:
        idx += der[1] & 0x7F
    if der[idx] != 0x02:
        raise ValueError("Expected INTEGER for r")
    r_len = der[idx + 1]
    r_bytes = der[idx + 2 : idx + 2 + r_len]
    idx = idx + 2 + r_len
    if der[idx] != 0x02:
        raise ValueError("Expected INTEGER for s")
    s_len = der[idx + 1]
    s_bytes = der[idx + 2 : idx + 2 + s_len]
    return int.from_bytes(r_bytes, "big").to_bytes(size, "big") + int.from_bytes(s_bytes, "big").to_bytes(size, "big")


def make_jwt(key_id: str, issuer_id: str, key_path: str) -> str:
    now = int(time.time())
    header = b64url(json.dumps({"alg": "ES256", "kid": key_id, "typ": "JWT"}, separators=(",", ":")).encode())
    payload = b64url(json.dumps({"iss": issuer_id, "iat": now, "exp": now + 600, "aud": "appstoreconnect-v1"}, separators=(",", ":")).encode())
    der_sig = subprocess.run(
        ["openssl", "dgst", "-sha256", "-sign", key_path],
        input=f"{header}.{payload}".encode("ascii"),
        check=True,
        capture_output=True,
    ).stdout
    return f"{header}.{payload}.{b64url(der_to_raw_rs(der_sig))}"


def get(token: str, path: str, query: dict) -> dict:
    url = f"{API}/{path}?{urllib.parse.urlencode(query)}"
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def find_app(token: str, bundle_id: str) -> str:
    body = get(token, "apps", {"filter[bundleId]": bundle_id, "fields[apps]": "bundleId", "limit": 200})
    for item in body.get("data", []):
        if item.get("attributes", {}).get("bundleId") == bundle_id:
            return str(item["id"])
    return ""


def build_versions(token: str, app_id: str, sort: str, limit: int) -> list[int]:
    body = get(token, "builds", {"filter[app]": app_id, "sort": sort, "fields[builds]": "version", "limit": limit})
    versions = (str(item.get("attributes", {}).get("version", "")).strip() for item in body.get("data", []))
    return [int(v) for v in versions if v.isdigit()]


def main() -> None:
    fallback = int(os.environ["FALLBACK_VERSION"])
    bundle_id = os.environ["IOS_BUNDLE_ID"]
    token = make_jwt(os.environ["ASC_API_KEY_ID"], os.environ["ASC_API_ISSUER_ID"], os.environ["ASC_KEY_PATH"])
    try:
        app_id = find_app(token, bundle_id)
    except urllib.error.HTTPError as exc:
        sys.exit(f"::error::App Store Connect app lookup failed with HTTP {exc.code}. Check the API key secrets and the key's role.")

    version = fallback
    if app_id:
        try:
            versions = build_versions(token, app_id, "-version", 200)
            if len(versions) >= 200:
                versions.extend(build_versions(token, app_id, "-uploadedDate", 50))
            version = max(versions) + 1 if versions else 1
        except Exception as exc:
            print(f"::warning::Failed to query App Store Connect builds ({type(exc).__name__}); falling back to {fallback}")
        print(f"App Store Connect app {app_id} for {bundle_id}; next build {version}")

    with open(os.environ["GITHUB_OUTPUT"], "a") as out:
        out.write(f"app_id={app_id}\nversion={version}\n")


if __name__ == "__main__":
    main()
