// Writes js/config.js from environment variables at container start, and prints the
// Content-Security-Policy that allows the page to call those two origins.
//
//   node scripts/write-config.mjs <output path>
//
// Only browser-safe values belong in config.js. The key must be a publishable key or an anon JWT,
// the URLs must be bare origins, and a refused value is never echoed.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const BASE_CSP = "script-src 'self'; object-src 'none'; base-uri 'self'";
const REQUIRED = ["API_URL", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY"];

const jwtPayload = (value) => {
  const parts = value.split(".");
  if (parts.length !== 3 || !parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part))) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return payload && typeof payload === "object" ? payload : null;
  } catch {
    return null;
  }
};

// Allow-list: a new-style publishable key, or a legacy anon JWT. Nothing else reaches the browser.
const isPublishable = (value) => /^sb_publishable_[A-Za-z0-9_-]+$/.test(value) || jwtPayload(value)?.role === "anon";

// Second layer, applied to every variable: known secret shapes are refused outright.
const looksSecret = (value) =>
  /^sb_secret_/i.test(value) || /^sk-/i.test(value) || jwtPayload(value)?.role === "service_role";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

// The origin is rebuilt from checked parts, so nothing but [a-z0-9.-] and a numeric port can reach the CSP.
const origin = (name, value) => {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} is not a valid URL`);
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname))) {
    throw new Error(`${name} must be an https URL (http only for localhost)`);
  }
  if (url.username || url.password) throw new Error(`${name} must not contain credentials`);
  if (url.pathname !== "/" || url.search || url.hash || /[?#]/.test(value)) {
    throw new Error(`${name} must be an origin only, with no path, query or fragment`);
  }
  if (!/^[a-z0-9.-]+$/.test(url.hostname) || !/^[0-9]*$/.test(url.port)) throw new Error(`${name} is not a valid URL`);
  return `${url.protocol}//${url.hostname}${url.port ? `:${url.port}` : ""}`;
};

// JSON.stringify leaves U+2028/U+2029 and "</script>" as they are; escape them too.
const literal = (value) =>
  JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

export function buildConfig(env) {
  const values = {};
  for (const name of REQUIRED) {
    const value = (env[name] ?? "").trim();
    if (!value) throw new Error(`${name} is missing or empty`);
    if (looksSecret(value)) throw new Error(`${name} looks like a secret key; only the publishable key may reach the browser`);
    values[name] = value;
  }
  if (!isPublishable(values.SUPABASE_PUBLISHABLE_KEY)) {
    throw new Error("SUPABASE_PUBLISHABLE_KEY must be a Supabase publishable key or a legacy anon JWT");
  }
  const apiUrl = origin("API_URL", values.API_URL);
  const supabaseUrl = origin("SUPABASE_URL", values.SUPABASE_URL);
  const config = `{ apiUrl: ${literal(apiUrl)}, supabaseUrl: ${literal(supabaseUrl)}, supabasePublishableKey: ${literal(values.SUPABASE_PUBLISHABLE_KEY)} }`;
  return {
    configJs: `// Written at container start by scripts/write-config.mjs.\nexport const config = ${config};\n`,
    csp: `${BASE_CSP}; connect-src 'self' ${apiUrl} ${supabaseUrl}`,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[2];
  try {
    if (!out) throw new Error("usage: write-config.mjs <output path>");
    const { configJs, csp } = buildConfig(process.env);
    writeFileSync(out, configJs);
    process.stdout.write(csp);
  } catch (error) {
    process.stderr.write(`write-config: ${error.message}\n`);
    process.exit(1);
  }
}
