"""Unit tests for the remote-journey guards (tests/remote_guard.py). Pure functions, no network."""

import pytest

from tests.remote_guard import DEFAULT_ALLOWED_HOSTS, check_base_url, check_supabase_match, config_supabase_url, origin

DEV = f"https://{DEFAULT_ALLOWED_HOSTS}"
PROD = "https://frontend-production-9719021e.up.railway.app"


@pytest.mark.parametrize("allowed", [None, "", "   "])
def test_the_dev_frontend_is_allowed_by_default(allowed):
    assert check_base_url(DEV, allowed, None) is None
    assert check_base_url(DEV + "/", allowed, None) is None


def test_the_host_comparison_ignores_case_and_port_and_path():
    assert check_base_url(f"HTTPS://{DEFAULT_ALLOWED_HOSTS.upper()}:443/auth.html", None, None) is None


@pytest.mark.parametrize(
    "url",
    [
        PROD,
        "https://example.com",
        f"https://{DEFAULT_ALLOWED_HOSTS}.evil.example",
        f"https://evil.example/{DEFAULT_ALLOWED_HOSTS}",
        f"https://{DEFAULT_ALLOWED_HOSTS}@evil.example",
        "http://localhost:3000",
    ],
)
def test_a_host_outside_the_default_allowlist_is_refused(url):
    assert "not in E2E_ALLOWED_HOSTS" in check_base_url(url, None, None)


@pytest.mark.parametrize("url", ["", "   ", "not a url", "frontend-dev-ab48a582.up.railway.app", "https://"])
def test_a_url_without_a_host_is_refused(url):
    assert "no host" in check_base_url(url, None, None)


def test_a_custom_allowlist_replaces_the_default():
    allowed = " preview-1.up.railway.app , Preview-2.up.railway.app ,,"
    assert check_base_url("https://preview-2.up.railway.app", allowed, None) is None
    assert "not in E2E_ALLOWED_HOSTS" in check_base_url(DEV, allowed, None)


@pytest.mark.parametrize("flag", [None, "", "0", "true", "yes", " 1"])
def test_a_production_host_needs_the_explicit_flag_even_when_allowlisted(flag):
    host = PROD.removeprefix("https://")
    assert "looks like production" in check_base_url(PROD, host, flag)


def test_a_production_host_runs_only_when_allowlisted_and_flagged():
    host = PROD.removeprefix("https://")
    assert check_base_url(PROD, host, "1") is None
    assert "not in E2E_ALLOWED_HOSTS" in check_base_url(PROD, None, "1")


def test_origin_normalises_and_drops_path_query_and_credentials():
    assert origin("HTTPS://Abc.Supabase.co/rest/v1?apikey=secret") == "https://abc.supabase.co"
    assert origin("https://user:pw@abc.supabase.co:8443/") == "https://abc.supabase.co:8443"
    assert origin("abc.supabase.co") == ""
    assert origin("https://abc.supabase.co:notaport") == ""


@pytest.mark.parametrize(
    "text",
    [
        'export const config = {\n  apiUrl: "https://api",\n  supabaseUrl: "https://abc.supabase.co",\n};',
        'export const config = {"apiUrl":"https://api","supabaseUrl":"https://abc.supabase.co","supabasePublishableKey":"k"};',
        "export const config = { supabaseUrl : 'https://abc.supabase.co' };",
    ],
)
def test_config_supabase_url_reads_hand_written_and_generated_config(text):
    assert config_supabase_url(text) == "https://abc.supabase.co"


def test_matching_origins_pass_even_with_a_trailing_slash_or_case_difference():
    text = 'export const config = {"supabaseUrl":"https://ABC.supabase.co/"};'
    assert check_supabase_match(text, "https://abc.supabase.co") is None


@pytest.mark.parametrize("text", ["", "export const config = {};", "supabaseUrl: undefined"])
def test_a_config_without_supabase_url_is_refused(text):
    assert "no supabaseUrl" in check_supabase_match(text, "https://abc.supabase.co")


def test_a_different_supabase_is_refused_without_echoing_keys():
    text = 'export const config = {"supabaseUrl":"https://other.supabase.co","supabasePublishableKey":"sb_publishable_SECRETISH"};'
    problem = check_supabase_match(text, "https://abc.supabase.co/?apikey=sb_secret_x")
    assert "https://other.supabase.co" in problem and "https://abc.supabase.co" in problem
    assert "sb_publishable" not in problem and "sb_secret" not in problem and "apikey" not in problem


def test_an_unparseable_supabase_url_is_refused():
    problem = check_supabase_match('{"supabaseUrl":"sb_publishable_oops"}', "https://abc.supabase.co")
    assert "(unparseable)" in problem and "sb_publishable" not in problem
