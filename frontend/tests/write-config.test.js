import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { buildConfig } from "../scripts/write-config.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "write-config.mjs");

const good = () => ({
  API_URL: "https://api.example.up.railway.app",
  SUPABASE_URL: "https://abcd.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abc123",
});

const loadConfig = (source) => {
  // config.js is an ES module exporting `config`; evaluate it without writing a module file.
  const body = source.replace("export const config =", "return");
  return new Function(body)();
};

test("happy path: config.js exports the three values and the CSP allows the two origins", () => {
  const { configJs, csp } = buildConfig(good());
  assert.deepEqual(loadConfig(configJs), {
    apiUrl: "https://api.example.up.railway.app",
    supabaseUrl: "https://abcd.supabase.co",
    supabasePublishableKey: "sb_publishable_abc123",
  });
  assert.equal(
    csp,
    "script-src 'self'; object-src 'none'; base-uri 'self'; " +
      "connect-src 'self' https://api.example.up.railway.app https://abcd.supabase.co",
  );
});

test("a trailing slash or path in a URL is reduced to its origin", () => {
  const { configJs, csp } = buildConfig({ ...good(), API_URL: "https://api.example.com/", SUPABASE_URL: "https://abcd.supabase.co/rest" });
  const config = loadConfig(configJs);
  assert.equal(config.apiUrl, "https://api.example.com");
  assert.equal(config.supabaseUrl, "https://abcd.supabase.co");
  assert.match(csp, /connect-src 'self' https:\/\/api\.example\.com https:\/\/abcd\.supabase\.co$/);
});

for (const name of ["API_URL", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY"]) {
  test(`missing ${name} is refused`, () => {
    const env = good();
    delete env[name];
    assert.throws(() => buildConfig(env), new RegExp(name));
  });

  test(`empty or blank ${name} is refused`, () => {
    assert.throws(() => buildConfig({ ...good(), [name]: "" }), new RegExp(name));
    assert.throws(() => buildConfig({ ...good(), [name]: "   " }), new RegExp(name));
  });
}

test("a secret-looking key is refused, without echoing the value", () => {
  for (const key of ["sb_secret_abc123", "  sb_secret_x", "SB_SECRET_X"]) {
    assert.throws(
      () => buildConfig({ ...good(), SUPABASE_PUBLISHABLE_KEY: key }),
      (error) => /secret/i.test(error.message) && !error.message.includes(key.trim()),
    );
  }
});

test("a legacy service_role JWT is refused", () => {
  const payload = Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url");
  const jwt = `eyJhbGciOiJIUzI1NiJ9.${payload}.sig`;
  assert.throws(() => buildConfig({ ...good(), SUPABASE_PUBLISHABLE_KEY: jwt }), /secret/i);
});

test("a secret key in any variable is refused", () => {
  assert.throws(() => buildConfig({ ...good(), API_URL: "sb_secret_abc" }), /secret/i);
});

test("quotes, backslashes, newlines and </script> in the key are escaped, not executed", () => {
  const key = `a"b'c\\d\ne</script>\u2028f`;
  const { configJs } = buildConfig({ ...good(), SUPABASE_PUBLISHABLE_KEY: key });
  assert.equal(loadConfig(configJs).supabasePublishableKey, key);
  assert.ok(!configJs.includes("</script>"));
  assert.equal(configJs.trim().split("\n").length, 1 + 1, "header comment plus one line of code");
});

test("a URL that is not http(s), or not a URL, is refused", () => {
  for (const url of ["javascript:alert(1)", "ftp://x.example", "not a url", "https://a.example; script-src *"]) {
    assert.throws(() => buildConfig({ ...good(), API_URL: url }), /API_URL/);
  }
});

test("CLI writes the file and prints the CSP; on error exits non-zero and writes nothing", () => {
  const dir = mkdtempSync(join(tmpdir(), "write-config-"));
  const out = join(dir, "config.js");
  const csp = execFileSync(process.execPath, [script, out], { env: good(), encoding: "utf8" });
  assert.match(csp, /^script-src 'self'.*connect-src/);
  assert.equal(loadConfig(readFileSync(out, "utf8")).apiUrl, good().API_URL);

  const badOut = join(dir, "bad.js");
  const failed = spawnSync(process.execPath, [script, badOut], { env: { ...good(), SUPABASE_URL: "" }, encoding: "utf8" });
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /SUPABASE_URL/);
  assert.equal(failed.stdout, "");
  assert.ok(!existsSync(badOut));
});
