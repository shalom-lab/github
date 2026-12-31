import assert from "node:assert/strict";
import test from "node:test";
import { inspectSecrets, parseSecretsText } from "../src/lib/parseSecrets.ts";
import { openTemplate, sealTemplate } from "../src/lib/backup.ts";
import { injectSecrets, listSecretNames } from "../src/lib/github.ts";

const sample = "  # 测试\r\nURL=https://example.org/?x=1#demo\r\n\r\nEMPTY=\"\"\r\n";

test("keep value punctuation and skip blank template fields", () => {
  const result = inspectSecrets(sample);
  assert.deepEqual(result.keys, ["URL"]);
  assert.deepEqual(result.empty, ["EMPTY"]);
  assert.equal(result.values.URL, "https://example.org/?x=1#demo");
  assert.deepEqual(inspectSecrets('{"A":0,"B":false,"C":" "}').keys, ["A", "B"]);
});

test("report invalid and duplicate keys without including values", () => {
  assert.match(inspectSecrets("A=\n# note\na=value").error, /第 3 行与第 1 行/);
  assert.throws(() => parseSecretsText('{"A":1,"A":2}'), /重复/);
  assert.throws(() => parseSecretsText('{"a":1,"\\u0041":2}'), /重复/);
  assert.throws(() => parseSecretsText('{"GITHUB_KEY":"value"}'), /名称无效/);
  assert.doesNotMatch(inspectSecrets('{"A":broken}').error, /broken/);
  assert.equal(parseSecretsText('__proto__=value').__proto__, "value");
});

test("backup round-trips the original template and rejects a wrong password", async () => {
  const backup = await sealTemplate("测试", sample, "test-password");
  assert.equal((await backup.text()).includes("example.org"), false);
  await assert.rejects(openTemplate(backup, "bad-password"));
  assert.deepEqual(await openTemplate(backup, "test-password"), { name: "测试", json: sample });
});

test("preview reads all pages and normalizes names", async t => {
  t.mock.method(globalThis, "fetch", async url => {
    const page = new URL(url).searchParams.get("page");
    return Response.json({ total_count: 2, secrets: [{ name: page === "1" ? "a" : "B" }] });
  });
  assert.deepEqual([...await listSecretNames("test", "demo/app", new AbortController().signal)], ["A", "B"]);
});

test("failed public key lookup does not stop other repositories", async t => {
  const sodium = (await import("libsodium-wrappers")).default;
  await sodium.ready;
  const keys = sodium.crypto_box_keypair();
  const writes = [];
  const variant = sodium.base64_variants.ORIGINAL;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.includes("/blocked/")) return new Response(null, { status: 403 });
    if (url.endsWith("/public-key")) return Response.json({ key_id: "k", key: sodium.to_base64(keys.publicKey, variant) });
    const { encrypted_value } = JSON.parse(init.body);
    const bytes = sodium.from_base64(encrypted_value, variant);
    writes.push(sodium.to_string(sodium.crypto_box_seal_open(bytes, keys.publicKey, keys.privateKey)));
    return new Response(null, { status: 204 });
  });
  const progress = [];
  const results = await injectSecrets("test", [
    { repo: "demo/blocked", keys: ["X", "Y"] },
    { repo: "demo/app", keys: ["Y"] },
  ], { X: "first", Y: "second" }, n => progress.push(n));
  assert.deepEqual(writes, ["second"]);
  assert.deepEqual(results.map(r => r.ok), [false, false, true]);
  assert.deepEqual(progress, [2, 3]);
});
