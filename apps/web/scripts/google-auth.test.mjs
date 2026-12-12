import assert from "node:assert/strict";
import { createHash, randomBytes, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import * as jose from "jose";
import ts from "typescript";
import { z } from "zod";

const { privateKey, publicKey } = await jose.generateKeyPair("RS256");
const jwk = { ...await jose.exportJWK(publicKey), kid: "test-key" };

function load(file, dependencies, globals = {}) {
  const exports = {};
  const source = readFileSync(new URL("../src/lib/" + file + ".ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  runInNewContext(outputText, {
    exports, require: (id) => dependencies[id], URL, URLSearchParams, TextEncoder, AbortSignal, ...globals,
  });
  return exports;
}

function fixture(exchange, blockedKeys = false) {
  const env = {
    AUTH_URL: "https://siq.example", AUTH_SECRET: randomBytes(32).toString("hex"),
    AUTH_GOOGLE_ID: "client-id", AUTH_GOOGLE_SECRET: "client-secret", NODE_ENV: "production",
  };
  const jar = new Map();
  const requests = [];
  const auth = load("google-auth", {
    "node:crypto": { randomBytes, createHash },
    "next/headers": { cookies: async () => ({
      get: (name) => jar.get(name),
      set: (name, value, options) => jar.set(name, { value, options }),
    }) },
    jose: blockedKeys ? jose : { ...jose, createRemoteJWKSet: () => jose.createLocalJWKSet({ keys: [jwk] }) },
    zod: { z },
    "@/lib/validators": load("validators", { zod: { z } }),
  }, {
    process: { env }, crypto: webcrypto,
    fetch: async (url, options) => {
      requests.push({ url, ...options });
      if (String(url).endsWith("/certs")) return new Response(null, { status: 403 });
      if (exchange) return exchange();
      return Response.json({ id_token: new URLSearchParams(options.body).get("code") });
    },
  });
  return { auth, jar, env, requests, config: auth.googleConfig() };
}

test("Google requires server credentials and a secure public origin", async () => {
  const { env, auth } = fixture();
  env.AUTH_URL = "http://siq.example";
  assert.equal(auth.googleConfig(), null);
  env.AUTH_URL = "http://localhost:3100";
  assert.equal(auth.googleConfig().redirect, "http://localhost:3100/api/auth/callback/google");
  env.AUTH_GOOGLE_SECRET = "";
  assert.equal((await auth.googlePageProps()).googleEnabled, false);
});

test("the signed flow binds the invite and PKCE verifier to this browser", async () => {
  const { auth, config, jar } = fixture();
  const url = await auth.startGoogle(config, new URLSearchParams({ invite: "siq-test", remember: "true" }));
  assert.equal(url.origin, "https://accounts.google.com");
  assert.equal(url.searchParams.has("client_secret"), false);
  const flow = await auth.readGoogleFlow(config);
  assert.equal(flow.state, url.searchParams.get("state"));
  assert.equal(flow.nonce, url.searchParams.get("nonce"));
  assert.equal(flow.remember, true);
  assert.equal(auth.returnPath(flow, true), "/join/SIQ-TEST");
  assert.equal(createHash("sha256").update(flow.verifier).digest("base64url"), url.searchParams.get("code_challenge"));
  const cookie = jar.get("__Host-siq-google");
  assert.equal(cookie.options.httpOnly, true);
  assert.equal(cookie.options.secure, true);
  assert.equal(cookie.options.maxAge, 600);
  cookie.value = "x" + cookie.value;
  assert.equal(await auth.readGoogleFlow(config), null);
  const rejected = await auth.startGoogle(config, new URLSearchParams({ invite: "//other.example" }));
  assert.equal(rejected.href, config.origin + "/login?google=invite");
});

test("desktop approval returns only to the SIQ request bound to the browser", async () => {
  const { auth, config } = fixture();
  const desktopRequest = "eaf579c0-7e82-4222-8766-3f93de8f955c";
  const url = await auth.startGoogle(config, new URLSearchParams({ desktopRequest }));
  assert.equal(url.searchParams.get("redirect_uri"), config.redirect);
  assert.equal(url.href.includes(desktopRequest), false);
  const flow = await auth.readGoogleFlow(config);
  assert.equal(auth.returnPath(flow, true), "/desktop/sign-in/" + desktopRequest);
  const bad = await auth.startGoogle(config, new URLSearchParams({ desktopRequest: "//other.example/" }));
  assert.equal(bad.origin, config.origin);
});

test("Google errors report only a safe stage and reason", async () => {
  for (const [exchange, expected] of [
    [() => Response.json({ error: "invalid_client", error_description: "private" }, { status: 401 }), "HTTP 401 invalid_client"],
    [() => new Response("private", { status: 403 }), "HTTP 403 rejected"],
    [() => { throw new TypeError("private", { cause: { code: "ENOTFOUND" } }); }, "ENOTFOUND"],
    [() => Response.json({ access_token: "private" }), "missing_id_token"],
  ]) {
    const { auth, config } = fixture(exchange);
    await auth.startGoogle(config, new URLSearchParams());
    await assert.rejects(auth.getGoogleProfile(config, "private", await auth.readGoogleFlow(config)),
      (error) => error.stage === "exchange" && error.message === expected);
  }
});

test("blocked JWKS permits only the direct Google HTTPS token response with valid claims", async () => {
  let token, endpoint = "https://oauth2.googleapis.com/token";
  const { auth, config } = fixture(() => {
    const response = Response.json({ id_token: token, access_token: "provider-response" });
    return Object.defineProperty(response, "url", { value: endpoint });
  }, true);
  await auth.startGoogle(config, new URLSearchParams());
  const flow = await auth.readGoogleFlow(config);
  async function direct(overrides = {}) {
    token = await new jose.SignJWT({
      sub: "stable-id", email: "user@example.com", email_verified: true, nonce: flow.nonce,
      aud: config.clientId, iss: "https://accounts.google.com",
      at_hash: createHash("sha256").update("provider-response").digest().subarray(0, 16).toString("base64url"),
      exp: Math.floor(Date.now() / 1000) + 300, ...overrides,
    }).setIssuedAt().setProtectedHeader({ alg: "RS256", kid: "test-key" }).sign(privateKey);
    return auth.getGoogleProfile(config, "server-issued-code", flow);
  }
  assert.equal((await direct()).sub, "stable-id");
  for (const invalid of [{ aud: "other" }, { exp: 1 }, { nonce: "wrong" }, { azp: "wrong" },
    { iss: "unknown" }, { email_verified: false }, { at_hash: "wrong" }]) await assert.rejects(direct(invalid));
  endpoint = "https://not-google.example/token";
  await assert.rejects(direct());
});

test("Google ID tokens require a valid nonce, issuer, client, expiry and verified email", async () => {
  const { auth, config, requests } = fixture();
  await auth.startGoogle(config, new URLSearchParams());
  const flow = await auth.readGoogleFlow(config);
  async function profile(overrides) {
    const token = await new jose.SignJWT({
      sub: "stable-id", email: "Person@example.com", email_verified: true, nonce: flow.nonce,
      aud: config.clientId, iss: "https://accounts.google.com",
      exp: Math.floor(Date.now() / 1000) + 300, ...overrides,
    }).setIssuedAt().setProtectedHeader({ alg: "RS256", kid: "test-key" }).sign(privateKey);
    return auth.getGoogleProfile(config, token, flow);
  }
  assert.equal((await profile()).email, "person@example.com");
  assert.equal(new URLSearchParams(requests[0].body).get("code_verifier"), flow.verifier);
  for (const invalid of [
    { nonce: "stale" }, { iss: "other" }, { aud: "other" }, { azp: "other" },
    { email_verified: false }, { exp: 1 }, { sub: "" },
  ]) await assert.rejects(profile(invalid));
});
