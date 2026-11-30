// Writes js/config.js from environment variables at container start, and prints the
// Content-Security-Policy that allows the page to call those two origins.
//
//   node scripts/write-config.mjs <output path>
//
// Only browser-safe values belong in config.js. The script refuses anything that looks like a
// Supabase secret key, and never echoes a refused value.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const BASE_CSP = "script-src 'self'; object-src 'none'; base-uri 'self'";
const REQUIRED = ["API_URL", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY"];

const looksSecret = (value) => {
  if (/^sb_secret_/i.test(value)) return true;
  // Legacy keys are JWTs; the service_role one bypasses RLS.
  const parts = value.split(".");
  if (parts.length === 3) {
    try {
      return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"))?.role === "service_role";
    } catch {
      return false;
    }
  }
  return false;
};

const origin = (name, value) => {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} is not a valid URL`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error(`${name} must be an http(s) URL`);
  if (url.origin !== `${url.protocol}//${url.host}` || /[\s;,']/.test(value)) throw new Error(`${name} is not a valid URL`);
  return url.origin;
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
