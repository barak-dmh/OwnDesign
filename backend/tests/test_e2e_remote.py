"""Smoke journey against a deployed environment (a Railway preview or dev deployment).

Runs only when E2E_BASE_URL names the deployed frontend, for example:

    railway run -e dev -s backend -- env E2E_BASE_URL=https://<frontend-host> uv run pytest tests/test_e2e_remote.py

No local server is started: the page talks to the deployed backend named in the deployed config.js, so the
journey proves the deployment's CORS and Content-Security-Policy as well as the app. The Supabase settings
in the environment must be the deployed environment's, so the make_user teardown deletes the test accounts
the journey creates there.

Two guards run before the browser starts and fail the test (they never skip it): the host of E2E_BASE_URL
must be in E2E_ALLOWED_HOSTS (comma-separated, default the dev frontend), a host containing "production"
also needs E2E_ALLOW_PRODUCTION=1, and the deployed config.js must name the same Supabase as the settings.

E2E_SIGN_IN=1 replaces the sign-up with a confirmed account made by the admin key and a sign-in through the
form, for an environment that confirms email addresses (production).
"""

import os
import re

import httpx
import pytest

from tests.conftest import needs_supabase, unique_email
from tests.remote_guard import check_base_url, check_supabase_match

SITE = os.getenv("E2E_BASE_URL", "").rstrip("/")

pytestmark = [
    needs_supabase,
    pytest.mark.skipif(not SITE, reason="E2E_BASE_URL is not set (remote journey only)"),
]

# Messages are shown without query strings or fragments, so no key or token in a URL reaches the output.
_URL_TAIL = re.compile(r"[?#][^\s'\"]*")


@pytest.fixture(scope="session", autouse=True)
def _remote_target_is_safe():
    # Session-scoped and autouse, so it runs before the browser and make_user fixtures. The host check makes
    # no request at all, so a refused host is never contacted.
    problem = check_base_url(SITE, os.getenv("E2E_ALLOWED_HOSTS"), os.getenv("E2E_ALLOW_PRODUCTION"))
    if problem:
        pytest.fail(problem, pytrace=False)

    from app.db import settings

    response = httpx.get(f"{SITE}/js/config.js", timeout=15, follow_redirects=False)
    if response.status_code != 200:
        pytest.fail(f"{SITE}/js/config.js returned HTTP {response.status_code}", pytrace=False)
    problem = check_supabase_match(response.text, settings().supabase_url)
    if problem:
        pytest.fail(problem, pytrace=False)


def _redact(text: str) -> str:
    return _URL_TAIL.sub("?…", text)


def _is_csp_violation(text: str) -> bool:
    return "Content Security Policy" in text or "Content-Security-Policy" in text


def test_designer_signs_up_creates_and_opens_a_project_on_the_deployment(page, make_user):
    # make_user is not called: its teardown deletes every test account, including the one signed up below.
    console: list[str] = []
    failed: list[str] = []
    page.on("console", lambda message: console.append(message.text))
    page.on("pageerror", lambda error: console.append(str(error)))
    # ERR_ABORTED is a fetch the browser cancelled because the page navigated away; a CORS refusal shows as
    # ERR_FAILED and a CSP block as ERR_BLOCKED_BY_CSP, so those still count.
    page.on(
        "requestfailed",
        lambda request: request.failure == "net::ERR_ABORTED" or failed.append(f"{request.method} {request.url} {request.failure}"),
    )

    if os.getenv("E2E_SIGN_IN") == "1":
        # Production confirms email addresses, so a sign-up gets no session there. Instead a confirmed account
        # is made with the admin key (make_user deletes it afterwards), its studio is created through the
        # deployed API, and the journey signs in through the form.
        user = make_user("e2e-remote")
        page.goto(f"{SITE}/auth.html?next=studio.html")
        api_url = page.evaluate('async () => (await import("/js/config.js")).config.apiUrl')
        created = httpx.post(f"{api_url}/v1/studios", json={"name": "Remote E2E Studio"}, headers=user.headers, timeout=30)
        assert created.status_code == 201, f"studio creation answered {created.status_code}"
        page.get_by_label("Email").fill(user.email)
        page.get_by_label("Password").fill(user.password)
        page.get_by_role("button", name="Sign in").click()
    else:
        # Sign up as a studio: the sign-up creates the studio and lands on its dashboard.
        page.goto(f"{SITE}/auth.html?mode=signup&role=studio")
        page.get_by_label("Studio name").fill("Remote E2E Studio")
        page.get_by_label("Email").fill(unique_email("e2e-remote"))
        page.get_by_label("Password").fill("e2e-Password-123")
        page.get_by_role("button", name="Create account").click()
    page.wait_for_url("**/studio.html")
    page.get_by_role("heading", name="Remote E2E Studio").wait_for()
    assert page.get_by_label("Studio link").input_value().startswith(f"{SITE}/entry.html?studio=remote-e2e-studio-")
    page.get_by_text("No projects yet").wait_for()

    # A call from the page to the deployed backend: the Authorization header forces a CORS preflight, so this
    # succeeds only if the backend allows this origin and the CSP connect-src allows the backend.
    result = page.evaluate(
        """async () => {
            const { config } = await import("/js/config.js");
            const response = await fetch(`${config.apiUrl}/health`, { headers: { Authorization: "Bearer e2e-probe" } });
            return { status: response.status, crossOrigin: new URL(config.apiUrl).origin !== location.origin };
        }"""
    )
    assert result == {"status": 200, "crossOrigin": True}

    # Create a project from the dashboard and save it to the studio.
    page.get_by_role("link", name="Create new project").click()
    page.wait_for_url("**/wizard.html")
    page.get_by_label("Project name").fill("Remote E2E Flat")
    page.get_by_role("button", name="Generate 2D canvas").click()
    page.wait_for_url("**/editor.html")
    walls = page.locator("#canvas [data-kind=walls]")
    walls.first.wait_for(state="attached")
    assert walls.count() == 8
    page.locator("#save").click()
    page.get_by_role("button", name="Save version").click()
    page.wait_for_url("**/editor.html?project=*")
    page.get_by_text("Saved · v1").wait_for()

    # Open it again from the dashboard.
    page.goto(f"{SITE}/studio.html")
    card = page.get_by_role("article", name="Remote E2E Flat")
    card.get_by_role("link", name="Launch 2D canvas").click()
    page.wait_for_url("**/editor.html?project=*")
    page.get_by_text("Editing as designer").wait_for()
    walls.first.wait_for(state="attached")
    assert walls.count() == 8
    assert page.locator(".version").count() == 1

    violations = [_redact(text) for text in console if _is_csp_violation(text)]
    assert not violations, f"CSP violations in the console: {violations}"
    failures = [_redact(entry) for entry in failed]  # pytest prints the asserted value, so it is redacted first
    assert not failures, f"Failed requests: {failures}"
