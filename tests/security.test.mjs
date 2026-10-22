import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { brotliCompressSync, deflateSync, gzipSync } from "node:zlib";
import { createApplication } from "../backend_dist/app.js";

async function startApplication(t) {
  const { server, io } = createApplication({
    production: false,
    database: { query: async () => ({ rows: [] }) },
    sendMail: async () => {},
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => io.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test("ordinary JSON requests still reach the API", async (t) => {
  const origin = await startApplication(t);
  const response = await fetch(`${origin}/api/python/pim`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: [] }),
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "No data provided" });
});

test("compressed JSON is rejected before decoding or routing", async (t) => {
  const origin = await startApplication(t);
  const json = Buffer.from('{"data":[]}');
  for (const [encoding, compress] of [
    ["br", brotliCompressSync],
    ["gzip", gzipSync],
    ["deflate", deflateSync],
  ]) {
    const response = await fetch(`${origin}/api/python/pim`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Encoding": encoding,
      },
      body: compress(json),
    });
    assert.equal(response.status, 415, encoding);
    await response.arrayBuffer();
  }
});

test("the API rate limit applies before JSON parsing", async (t) => {
  const origin = await startApplication(t);
  for (let i = 0; i < 120; i++) {
    const response = await fetch(`${origin}/api/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{",
    });
    assert.equal(response.status, 400);
    await response.arrayBuffer();
  }
  const response = await fetch(`${origin}/api/session`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Content-Encoding": "br",
    },
    body: brotliCompressSync(Buffer.from("{}")),
  });
  assert.equal(response.status, 429);
  assert.equal(typeof response.headers.get("retry-after"), "string");
  await response.arrayBuffer();
});
