// Pure helper for the sign-in page: no DOM, no network.
import { t } from "./i18n.js";

// Sign-in and sign-up errors come from Supabase in English. Known cases are shown in the active language;
// anything else gets a generic sentence, so no English text reaches a Hebrew page and no raw server text is echoed.
const AUTH_ERRORS = [
  [["invalid_credentials", "invalid login credentials"], "auth.err.invalid"],
  [["email_not_confirmed", "email not confirmed"], "auth.err.notConfirmed"],
  [["weak_password", "password should", "password is too weak"], "auth.err.weakPassword"],
  [["user_already_exists", "email_exists", "already registered", "already been registered"], "auth.err.exists"],
  [["over_request_rate_limit", "over_email_send_rate_limit", "rate limit", "too many requests"], "auth.err.rateLimit"],
];

export function authErrorMessage(error) {
  const code = String(error?.code ?? "").toLowerCase();
  const message = String(error?.message ?? "").toLowerCase();
  if (error?.status === 429) return t("auth.err.rateLimit");
  for (const [needles, key] of AUTH_ERRORS) if (needles.some((needle) => code === needle || message.includes(needle))) return t(key);
  return t("auth.err.generic");
}
