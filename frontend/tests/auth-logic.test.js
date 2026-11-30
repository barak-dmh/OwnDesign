import assert from "node:assert/strict";
import { test } from "node:test";
import { authErrorMessage } from "../js/auth-logic.js";
import { setLanguage, t } from "../js/i18n.js";

const CASES = [
  [{ code: "invalid_credentials", message: "Invalid login credentials" }, "auth.err.invalid"],
  [{ message: "Invalid login credentials" }, "auth.err.invalid"],
  [{ code: "email_not_confirmed", message: "Email not confirmed" }, "auth.err.notConfirmed"],
  [{ code: "weak_password", message: "Password should be at least 8 characters." }, "auth.err.weakPassword"],
  [{ message: "Password should contain at least one number" }, "auth.err.weakPassword"],
  [{ code: "user_already_exists", message: "User already registered" }, "auth.err.exists"],
  [{ message: "User already registered" }, "auth.err.exists"],
  [{ code: "over_request_rate_limit", message: "Request rate limit reached" }, "auth.err.rateLimit"],
  [{ code: "over_email_send_rate_limit", message: "email rate limit exceeded" }, "auth.err.rateLimit"],
  [{ status: 429, message: "x" }, "auth.err.rateLimit"],
];

test("known Supabase errors map to their messages", () => {
  for (const [error, key] of CASES) assert.equal(authErrorMessage(error), t(key), JSON.stringify(error));
});

test("unknown, empty or malformed errors get the generic message and never echo server text", () => {
  for (const error of [{ message: "database exploded: secret-token" }, {}, null, undefined, "boom", 42, { code: 5, message: {} }]) {
    assert.equal(authErrorMessage(error), t("auth.err.generic"), JSON.stringify(error));
  }
});

test("the messages are Hebrew when the language is Hebrew", () => {
  setLanguage("he");
  try {
    assert.equal(authErrorMessage({ code: "invalid_credentials" }), "האימייל או הסיסמה אינם נכונים.");
    assert.match(authErrorMessage({ message: "who knows" }), /[֐-׿]/);
  } finally {
    setLanguage("en");
  }
});
