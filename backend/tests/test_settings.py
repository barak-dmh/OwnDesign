"""Settings must never leak a secret: not in a validation error, not in a repr. No Supabase needed."""

import pytest
from pydantic import ValidationError

from app.db import Settings

FAKE_SECRET = "sb_secret_FAKEfakeFAKEfake0123456789"
FAKE_OPENAI = "sk-FAKEfakeFAKEfake0123456789abcdef"


@pytest.fixture()
def clean_env(monkeypatch):
    for name in ("SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "OPENAI_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    return monkeypatch


def test_missing_required_var_does_not_echo_secrets(clean_env):
    clean_env.setenv("SUPABASE_SECRET_KEY", FAKE_SECRET)
    clean_env.setenv("OPENAI_API_KEY", FAKE_OPENAI)
    clean_env.setenv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fake")
    with pytest.raises(ValidationError) as exc:
        Settings(_env_file=None)  # SUPABASE_URL missing
    message = str(exc.value)
    assert "supabase_url" in message
    for secret in (FAKE_SECRET, FAKE_OPENAI):
        assert secret not in message
        assert secret[-10:] not in message


def test_secrets_are_hidden_in_repr_and_readable_on_purpose(clean_env):
    s = Settings(
        _env_file=None,
        supabase_url="https://fake.supabase.co",
        supabase_publishable_key="sb_publishable_fake",
        supabase_secret_key=FAKE_SECRET,
        openai_api_key=FAKE_OPENAI,
    )
    assert FAKE_SECRET not in repr(s) and FAKE_OPENAI not in repr(s) and FAKE_SECRET not in str(s.model_dump())
    assert s.supabase_secret_key.get_secret_value() == FAKE_SECRET
    assert s.openai_api_key.get_secret_value() == FAKE_OPENAI


@pytest.mark.parametrize("value", [None, "", "   "])
def test_empty_or_missing_openai_key_means_no_client(clean_env, value):
    from app.routes import consultant

    kwargs = {} if value is None else {"openai_api_key": value}
    s = Settings(
        _env_file=None,
        supabase_url="https://fake.supabase.co",
        supabase_publishable_key="sb_publishable_fake",
        supabase_secret_key=FAKE_SECRET,
        **kwargs,
    )
    clean_env.setattr(consultant, "settings", lambda: s)
    assert consultant.get_openai() is None
