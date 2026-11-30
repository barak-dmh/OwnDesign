"""English / Hebrew messages: header parsing, translation coverage, and the API and consultant behaviour."""

import ast
from pathlib import Path

import pytest

from app import i18n
from app.i18n import HEBREW, LANGUAGE_LINE, TEMPLATES, language, translate
from tests.conftest import needs_supabase

APP = Path(__file__).resolve().parents[1] / "app"


@pytest.mark.parametrize(
    "header, expected",
    [
        (None, "en"), ("", "en"), ("   ", "en"),
        ("he", "he"), ("HE", "he"), ("he-IL", "he"), ("He-il", "he"),
        ("he-IL,he;q=0.9,en;q=0.8", "he"),
        ("en-US,he;q=0.9", "en"), ("en", "en"), ("fr", "en"), ("iw", "en"), ("*", "en"),
        ("he;q=0", "en"), ("heb", "en"), ("h", "en"), ("-he", "en"), ("he_IL", "en"),
        ("\x00\xff\xfe\x01", "en"), ("he\r\nX-Evil: 1", "en"), ("<script>he</script>", "en"),
        ("," + "he", "en"),
        ("he" + "-x" * 2000, "en"),   # over-long header
        ("a" * 10_000, "en"),         # 10 KB junk
        ("he," + "a" * 10_000, "en"),  # 10 KB, even though it starts with he
    ],
)
def test_language_parsing(header, expected):
    assert language(header) == expected


def test_language_reads_a_request_like_object():
    class Req:
        headers = {"accept-language": "he-IL"}

    class NoHeader:
        headers = {}

    assert language(Req()) == "he" and language(NoHeader()) == "en"


def _message_nodes():
    """Yield (file, node) for every message literal or f-string given to HTTPException."""
    for path in APP.rglob("*.py"):
        for node in ast.walk(ast.parse(path.read_text())):
            if isinstance(node, ast.Call) and getattr(node.func, "id", None) == "HTTPException":
                message = next((k.value for k in node.keywords if k.arg == "detail"), None)
                if message is None and len(node.args) > 1:
                    message = node.args[1]
                yield path, message


def _template_of(node: ast.JoinedStr) -> str:
    return "".join(p.value if isinstance(p, ast.Constant) else "{}" for p in node.values)


def test_every_http_exception_message_has_a_hebrew_entry():
    seen = 0
    for path, message in _message_nodes():
        if isinstance(message, ast.Constant):
            assert message.value in HEBREW, f"{path.name}: no Hebrew for {message.value!r}"
        elif isinstance(message, ast.JoinedStr):
            assert _template_of(message) in TEMPLATES, f"{path.name}: no template for the f-string"
        else:  # str(error) from ImageError: its messages are checked below
            assert path.name == "detection.py", f"{path.name}: unreviewed dynamic message"
        seen += 1
    assert seen >= 30


def test_image_error_messages_are_translated():
    tree = ast.parse((APP / "detection" / "model.py").read_text())
    found = {n.args[0].value for n in ast.walk(tree)
             if isinstance(n, ast.Call) and getattr(n.func, "id", None) == "ImageError"}
    assert found and found <= set(HEBREW)


def test_hebrew_entries_are_hebrew_and_keep_their_numbers():
    for english, hebrew in {**HEBREW, **TEMPLATES}.items():
        assert any("֐" <= c <= "׿" for c in hebrew), english
        assert english != hebrew
    for english, hebrew in TEMPLATES.items():
        assert english.count("{}") == hebrew.count("{}")


def test_translate_and_fallbacks():
    assert translate("Project not found", "he") == "הפרויקט לא נמצא"
    assert translate("Project not found", "en") == "Project not found"
    assert translate("Never seen this one", "he") == "Never seen this one"
    assert translate("", "he") == ""
    limit = 1234
    english = f"The brief's existing items would pass {limit} characters. Shorten them, then try again."
    assert translate(english, "en") == english
    hebrew = translate(english, "he")
    assert hebrew != english and "1234" in hebrew
    assert translate(english.replace("1234", "abc"), "he") == english.replace("1234", "abc")


def test_the_real_limit_text_matches_the_template():
    from app.routes.detection import EXISTING_ITEMS_LIMIT

    english = f"The brief's existing items would pass {EXISTING_ITEMS_LIMIT} characters. Shorten them, then try again."
    assert translate(english, "he") != english


def test_language_lines_are_two_fixed_sentences():
    assert set(LANGUAGE_LINE) == {"en", "he"}
    assert "Hebrew" in LANGUAGE_LINE["he"] and "English" in LANGUAGE_LINE["en"]
    assert i18n.language("he") in LANGUAGE_LINE


# ---- through the API ----

@needs_supabase
def test_401_in_hebrew_and_unchanged_in_english(api):
    english = api.get("/v1/me")
    assert english.status_code == 401
    assert english.json() == {"success": False, "data": None, "error": "Sign in required"}
    for header in ("he", "he-IL,he;q=0.9,en;q=0.8"):
        hebrew = api.get("/v1/me", headers={"Accept-Language": header})
        assert hebrew.status_code == 401
        assert hebrew.json() == {"success": False, "data": None, "error": HEBREW["Sign in required"]}
    for header in ("en-US,he;q=0.9", "fr", "", "iw"):
        assert api.get("/v1/me", headers={"Accept-Language": header}).json()["error"] == "Sign in required"


@needs_supabase
def test_bad_token_401_in_hebrew(api):
    headers = {"Authorization": "Bearer not-a-token", "Accept-Language": "he"}
    assert api.get("/v1/projects", headers=headers).json()["error"] == HEBREW["Invalid or expired session"]


@needs_supabase
def test_404_in_hebrew(api):
    english = api.get("/v1/studios/by-slug/no-such-studio-xyz")
    hebrew = api.get("/v1/studios/by-slug/no-such-studio-xyz", headers={"Accept-Language": "he"})
    assert english.status_code == hebrew.status_code == 404
    assert english.json()["error"] == "Studio not found"
    assert hebrew.json()["error"] == HEBREW["Studio not found"]


@needs_supabase
def test_422_in_hebrew_and_unchanged_in_english(api, make_user):
    auth = make_user("i18n").headers
    english = api.get("/v1/studios/not-a-uuid/audit", headers=auth)
    hebrew = api.get("/v1/studios/not-a-uuid/audit", headers={**auth, "Accept-Language": "he"})
    assert english.status_code == hebrew.status_code == 422
    assert english.json()["error"].startswith("Invalid input (")
    assert hebrew.json() == {"success": False, "data": None, "error": i18n.VALIDATION_HEBREW}
    assert "not-a-uuid" not in hebrew.text


@needs_supabase
def test_request_too_large_in_hebrew(api):
    big = b"x" * 2_100_000
    english = api.post("/v1/studios", content=big, headers={"Content-Type": "application/json"})
    hebrew = api.post("/v1/studios", content=big, headers={"Content-Type": "application/json", "Accept-Language": "he"})
    assert english.status_code == hebrew.status_code == 413
    assert english.json()["error"] == "Request too large"
    assert hebrew.json()["error"] == HEBREW["Request too large"]


@needs_supabase
def test_cors_preflight_allows_accept_language(api):
    from app.db import settings

    origin = settings().allowed_origins.split(",")[0].strip()
    response = api.options(
        "/v1/me",
        headers={"Origin": origin, "Access-Control-Request-Method": "GET",
                 "Access-Control-Request-Headers": "authorization,accept-language"},
    )
    assert response.status_code == 200
    assert "accept-language" in response.headers["access-control-allow-headers"].lower()
