"""Pure checks that keep the remote browser journey (test_e2e_remote.py) away from the wrong environment.

No network here: the caller fetches config.js and passes its text in.
"""

import re
from urllib.parse import urlsplit

DEFAULT_ALLOWED_HOSTS = "frontend-dev-ab48a582.up.railway.app"

# Matches `supabaseUrl: "…"` as written by hand and `"supabaseUrl": "…"` as written by JSON.stringify.
_SUPABASE_URL = re.compile(r"""["']?supabaseUrl["']?\s*:\s*["']([^"']+)["']""")


def origin(url: str) -> str:
    """scheme://host[:port], lowercased, or "" when the URL has no scheme or host."""
    parts = urlsplit(url.strip())
    if not parts.scheme or not parts.hostname:
        return ""
    try:
        port = parts.port
    except ValueError:
        return ""
    return f"{parts.scheme.lower()}://{parts.hostname}" + (f":{port}" if port else "")


def check_base_url(base_url: str, allowed_hosts: str | None, allow_production: str | None) -> str | None:
    """Return why base_url must not be used, or None when it may.

    allowed_hosts is the raw E2E_ALLOWED_HOSTS value (comma-separated; unset or blank means the default),
    allow_production the raw E2E_ALLOW_PRODUCTION value (only "1" counts).
    """
    host = urlsplit(base_url.strip()).hostname
    if not host:
        return f"E2E_BASE_URL has no host: {origin(base_url) or '(unparseable)'}"
    raw = allowed_hosts if allowed_hosts and allowed_hosts.strip() else DEFAULT_ALLOWED_HOSTS
    allowed = {entry.strip().lower() for entry in raw.split(",") if entry.strip()}
    if host not in allowed:
        return f"E2E_BASE_URL host {host} is not in E2E_ALLOWED_HOSTS ({', '.join(sorted(allowed))})"
    if "production" in host and allow_production != "1":
        return f"E2E_BASE_URL host {host} looks like production; set E2E_ALLOW_PRODUCTION=1 to run against it"
    return None


def config_supabase_url(config_js: str) -> str | None:
    """The supabaseUrl value in a config.js text, or None when there is none."""
    match = _SUPABASE_URL.search(config_js)
    return match.group(1) if match else None


def check_supabase_match(config_js: str, expected_url: str) -> str | None:
    """Return why the deployment's Supabase differs from the one the teardown would clean, or None.

    Only origins appear in the message, never keys.
    """
    found = config_supabase_url(config_js)
    if found is None:
        return "the deployed config.js has no supabaseUrl"
    deployed, local = origin(found), origin(expected_url)
    if not deployed or deployed != local:
        return (
            f"the deployment uses Supabase {deployed or '(unparseable)'} but the test settings use "
            f"{local or '(unparseable)'}; the teardown would not delete the accounts the journey creates"
        )
    return None
