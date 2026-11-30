"""Browser tests of the English / Hebrew language option: the switch, persistence, right-to-left layout,
Hebrew API errors, the Accept-Language header on every API request, and the language boot's edge cases.

Starts the backend and the static frontend itself unless they are already running.
"""

import json
import re
import sys
import time
import uuid
from types import SimpleNamespace
from urllib.parse import quote

import pytest

from app.i18n import HEBREW
from tests.conftest import needs_supabase
from tests.test_e2e import BACKEND, FRONTEND, SITE, _listening, _serve
from tests.test_geometry import VALID

pytestmark = [
    needs_supabase,
    pytest.mark.skipif(not (FRONTEND / "js" / "config.js").exists(), reason="frontend/js/config.js missing"),
]



def _dictionary(name: str) -> dict[str, str]:
    """Reads frontend/js/locales/<name>.js, so the tests follow wording changes instead of copying the text."""
    text = (FRONTEND / "js" / "locales" / f"{name}.js").read_text(encoding="utf-8")
    return {key: json.loads(f'"{value}"') for key, value in re.findall(r'^\s*"([\w.\-]+)":\s*"((?:[^"\\]|\\.)*)"', text, re.M)}


EN, HE = _dictionary("en"), _dictionary("he")
EN_HEADING = EN["home.headline"]
HE_HEADING = HE["home.headline"]
HE_PROJECT_NOT_FOUND = HEBREW["Project not found"]
API_PORT = ":8000/"


@pytest.fixture(scope="module")
def servers():
    if _listening(8000) or _listening(5500):
        time.sleep(1)
    started = [
        _serve(8000, [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000"], BACKEND),
        _serve(5500, [sys.executable, "-m", "http.server", "5500", "--bind", "127.0.0.1"], FRONTEND),
    ]
    yield
    for process in started:
        if process:
            process.terminate()
            process.wait(timeout=10)


@pytest.fixture
def he_page(browser):
    """A page in a browser that prefers Hebrew, with nothing stored."""
    context = browser.new_context(locale="he-IL")
    yield context.new_page()
    context.close()


def set_stored_language(page, value) -> None:
    """Stores `value` (any JSON) under od.lang before any page script runs."""
    page.add_init_script(f"try {{ localStorage.setItem('od.lang', {json.dumps(json.dumps(value))}) }} catch (e) {{}}")


def html_state(page) -> tuple[str, str]:
    return page.evaluate("[document.documentElement.lang, document.documentElement.dir]")


def sign_in_by_field(page, user, target: str) -> None:
    """Sign in without relying on labels, so it works in either language."""
    page.goto(f"{SITE}/auth.html?next={quote(target, safe='')}")
    page.locator("input[name=email]").fill(user.email)
    page.locator("input[name=password]").fill(user.password)
    page.locator("#submit").click()
    page.wait_for_url(lambda url: url.split("#")[0] == f"{SITE}/{target}")


@pytest.fixture
def world(api, make_user):
    designer = make_user("e2e-i18n-designer")
    studio = api.post("/v1/studios", json={"name": "Sdot Studio <b>&"}, headers=designer.headers).json()["data"]
    client = make_user("e2e-i18n-client")
    project = api.post(
        "/v1/projects", json={"studio_id": studio["id"], "name": "Dira \"A\" & Co", "property_type": "existing"}, headers=client.headers
    ).json()["data"]
    assert api.post(f"/v1/projects/{project['id']}/versions", json={"geometry": VALID}, headers=client.headers).status_code == 201
    return SimpleNamespace(designer=designer, client=client, studio=studio, pid=project["id"])


def test_language_switch_persists_and_flips_direction(servers, page):
    page.goto(f"{SITE}/index.html")
    page.get_by_role("heading", name=EN_HEADING).wait_for()
    assert html_state(page) == ["en", "ltr"]

    page.get_by_role("button", name="עברית").click()
    page.get_by_role("heading", name=HE_HEADING).wait_for()
    assert html_state(page) == ["he", "rtl"]
    assert page.get_by_role("button", name="עברית").get_attribute("aria-pressed") == "true"
    assert page.evaluate("JSON.parse(localStorage.getItem('od.lang'))") == "he"

    page.reload()
    page.get_by_role("heading", name=HE_HEADING).wait_for()
    assert html_state(page) == ["he", "rtl"]

    page.goto(f"{SITE}/auth.html")
    page.locator("#submit").wait_for()
    assert html_state(page) == ["he", "rtl"]
    assert page.locator("#submit").inner_text().strip() == HE["common.signIn"]

    page.goto(f"{SITE}/index.html")
    page.get_by_role("button", name="English").click()
    page.get_by_role("heading", name=EN_HEADING).wait_for()
    assert html_state(page) == ["en", "ltr"]
    assert page.evaluate("JSON.parse(localStorage.getItem('od.lang'))") == "en"
    page.goto(f"{SITE}/auth.html")
    assert page.locator("#submit").inner_text().strip() == EN["common.signIn"]
    assert html_state(page) == ["en", "ltr"]


def test_designer_in_hebrew_sees_hebrew_ui_and_untouched_user_data(servers, page, world):
    set_stored_language(page, "he")
    sign_in_by_field(page, world.designer, "studio.html")
    page.locator("#studio-name").wait_for()
    assert html_state(page) == ["he", "rtl"]
    assert page.locator("#studio-name").inner_text() == "Sdot Studio <b>&"  # as entered, not translated, not parsed
    assert page.locator("#studio-name b").count() == 0
    page.get_by_text(HE["studio.overview"]).first.wait_for()
    assert page.locator("[data-metric=projects]").locator("xpath=ancestor::div[contains(@class,'metric')]//dt").inner_text() == HE["common.projects"]

    # The client's project name stays exactly as typed in the directory.
    page.get_by_role("article", name='Dira "A" & Co').wait_for()
    assert page.locator("[data-metric=projects]").inner_text().strip() == "1"
    assert EN["studio.overview"] not in page.locator("main").inner_text()


def test_backend_error_is_shown_in_hebrew(servers, page, world):
    missing = str(uuid.uuid4())
    set_stored_language(page, "he")
    sign_in_by_field(page, world.client, f"design.html?project={missing}")
    page.locator(".toast.error").wait_for()
    message = page.locator(".toast.error").inner_text()
    assert HE_PROJECT_NOT_FOUND in message, message
    assert "not found" not in message.lower()
    assert page.locator("main").is_hidden()


def test_english_still_gets_the_english_error(servers, page, world):
    sign_in_by_field(page, world.client, f"design.html?project={uuid.uuid4()}")
    page.locator(".toast.error").wait_for()
    assert "not found" in page.locator(".toast.error").inner_text().lower()


def test_editor_canvas_stays_ltr_in_hebrew_document(servers, page, world):
    errors: list[str] = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    set_stored_language(page, "he")
    sign_in_by_field(page, world.client, f"editor.html?project={world.pid}")
    page.locator("#canvas [data-kind=walls]").first.wait_for(state="attached")
    # The plan has a door: drawing it once threw "t is not a function" (the wall thickness shadowed t()).
    page.locator("#canvas [data-kind=openings]").first.wait_for(state="attached")
    assert not errors, errors
    assert page.evaluate("document.dir") == "rtl"
    assert page.evaluate("getComputedStyle(document.querySelector('#canvas')).direction") == "ltr"
    assert page.locator("#tool-name").inner_text() == HE["editor.tool.select"]


def test_stranger_is_refused_in_hebrew(servers, page, make_user, world):
    stranger = make_user("e2e-i18n-stranger")
    set_stored_language(page, "he")
    for target in (f"design.html?project={world.pid}", f"consultant.html?project={world.pid}"):
        sign_in_by_field(page, stranger, target)
        page.locator(".toast.error").wait_for()
        message = page.locator(".toast.error").inner_text()
        assert HE_PROJECT_NOT_FOUND in message, message
        assert page.locator("main").is_hidden()
        assert "Dira" not in page.content()
        page.get_by_role("button", name=HE["common.signOut"]).click()
        page.wait_for_url("**/index.html")
    assert html_state(page) == ["he", "rtl"]  # signing out keeps the language


def test_designer_of_another_studio_is_refused_in_hebrew(servers, page, api, make_user, world):
    other = make_user("e2e-i18n-other-designer")
    assert api.post("/v1/studios", json={"name": "Other i18n Studio"}, headers=other.headers).status_code == 201
    set_stored_language(page, "he")
    sign_in_by_field(page, other, f"design.html?project={world.pid}")
    page.locator(".toast.error").wait_for()
    assert HE_PROJECT_NOT_FOUND in page.locator(".toast.error").inner_text()


@pytest.mark.parametrize("junk", ["fr", "{", 42, None, "", "HE", ["he"], {"a": 1}, "iw"])
def test_junk_stored_language_falls_back_to_english(servers, page, junk):
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    # Raw strings too: "{" is not valid JSON, which is the point.
    raw = junk if isinstance(junk, str) and junk == "{" else json.dumps(junk)
    page.add_init_script(f"try {{ localStorage.setItem('od.lang', {json.dumps(raw)}) }} catch (e) {{}}")
    page.goto(f"{SITE}/index.html")
    page.get_by_role("heading", name=EN_HEADING).wait_for()
    assert html_state(page) == ["en", "ltr"]
    assert errors == []


def test_browser_locale_hebrew_with_nothing_stored_boots_hebrew(servers, he_page):
    he_page.goto(f"{SITE}/index.html")
    he_page.get_by_role("heading", name=HE_HEADING).wait_for()
    assert html_state(he_page) == ["he", "rtl"]
    # An explicit English choice beats the browser's language.
    he_page.get_by_role("button", name="English").click()
    he_page.get_by_role("heading", name=EN_HEADING).wait_for()
    assert html_state(he_page) == ["en", "ltr"]


def test_every_api_request_carries_the_active_language(servers, page, world):
    seen = []
    page.on("request", lambda r: seen.append((r.url, r.headers.get("accept-language"))) if API_PORT in r.url else None)

    page.goto(f"{SITE}/index.html")
    page.evaluate("localStorage.setItem('od.lang', JSON.stringify('he'))")  # once, so the switch below can change it
    sign_in_by_field(page, world.designer, "studio.html")
    page.locator("#studio-name").wait_for()
    page.get_by_role("article", name='Dira "A" & Co').wait_for()
    assert seen, "the dashboard made no API request"
    assert {lang for _, lang in seen} == {"he"}, seen

    seen.clear()
    page.get_by_role("button", name="English").click()
    page.locator("#studio-name").wait_for()
    page.get_by_role("article", name='Dira "A" & Co').wait_for()
    assert seen, "no API request after switching language"
    assert {lang for _, lang in seen} == {"en"}, seen
