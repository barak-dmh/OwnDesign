import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from "node:fs";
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

test("a trailing slash is dropped; an explicit port is kept", () => {
  const { configJs, csp } = buildConfig({ ...good(), API_URL: "https://api.example.com/", SUPABASE_URL: "https://abcd.supabase.co:8443" });
  const config = loadConfig(configJs);
  assert.equal(config.apiUrl, "https://api.example.com");
  assert.equal(config.supabaseUrl, "https://abcd.supabase.co:8443");
  assert.match(csp, /connect-src 'self' https:\/\/api\.example\.com https:\/\/abcd\.supabase\.co:8443$/);
});

test("http is accepted only for localhost and 127.0.0.1", () => {
  for (const url of ["http://localhost:8000", "http://127.0.0.1:54321", "http://localhost"]) {
    assert.equal(loadConfig(buildConfig({ ...good(), API_URL: url }).configJs).apiUrl, url);
  }
  for (const url of ["http://api.example.com", "http://10.0.0.1", "http://localhost.example.com"]) {
    assert.throws(() => buildConfig({ ...good(), API_URL: url }), /API_URL/);
  }
});

test("a URL with a path, query, fragment, credentials or odd characters is refused, without echoing it", () => {
  const bad = [
    "https://abcd.supabase.co/rest",
    "https://abcd.supabase.co/rest/v1/",
    "https://abcd.supabase.co/?q=1",
    "https://abcd.supabase.co/#x",
    "https://user:pass@abcd.supabase.co",
    "https://user@abcd.supabase.co",
    'https://a"b.example.com',
    "https://a{b}.example.com",
    "https://a%22b.example.com",
    "https://[::1]",
  ];
  for (const url of bad) {
    assert.throws(
      () => buildConfig({ ...good(), SUPABASE_URL: url }),
      (error) => /SUPABASE_URL/.test(error.message) && !error.message.includes(url),
      url,
    );
  }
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

const jwt = (payload) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig`;

test("a publishable key or a legacy anon JWT is accepted", () => {
  for (const key of ["sb_publishable_abc123", "sb_publishable_A-b_9", jwt({ role: "anon", iss: "supabase" })]) {
    assert.equal(loadConfig(buildConfig({ ...good(), SUPABASE_PUBLISHABLE_KEY: key }).configJs).supabasePublishableKey, key);
  }
});

test("anything that is not a publishable key or an anon JWT is refused, without echoing the value", () => {
  const bad = [
    "sb_secret_abc123",
    "  sb_secret_x",
    "SB_SECRET_X",
    "sk-proj-FAKEfakeFAKE0123456789",
    "sk-FAKE0123456789",
    "random-string-1234567890",
    "sb_publishable_",
    "sb_publishable_abc def",
    'sb_publishable_a"b',
    "sb_publishable_a</script>",
    jwt({ role: "service_role" }),
    jwt({ role: "authenticated" }),
    jwt({}),
    "eyJhbGciOiJIUzI1NiJ9.not-json.sig",
    "a.b.c.d",
  ];
  for (const key of bad) {
    assert.throws(
      () => buildConfig({ ...good(), SUPABASE_PUBLISHABLE_KEY: key }),
      (error) => /SUPABASE_PUBLISHABLE_KEY/.test(error.message) && !error.message.includes(key.trim()),
      key,
    );
  }
});

test("a secret key in a URL variable is refused", () => {
  for (const value of ["sb_secret_abc", "sk-FAKE0123456789", jwt({ role: "service_role" })]) {
    assert.throws(
      () => buildConfig({ ...good(), API_URL: value }),
      (error) => /secret/i.test(error.message) && !error.message.includes(value),
    );
  }
});

test("the CLI can overwrite an existing config.js, as the image pre-creates it", () => {
  const dir = mkdtempSync(join(tmpdir(), "write-config-"));
  const out = join(dir, "config.js");
  writeFileSync(out, "");
  execFileSync(process.execPath, [script, out], { env: good(), encoding: "utf8" });
  assert.equal(loadConfig(readFileSync(out, "utf8")).supabasePublishableKey, good().SUPABASE_PUBLISHABLE_KEY);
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
