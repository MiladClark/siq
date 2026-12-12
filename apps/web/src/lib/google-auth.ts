import { createHash, randomBytes } from "node:crypto";
import { createRemoteJWKSet, customFetch, decodeJwt, decodeProtectedHeader, jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import { z } from "zod";
import { emailSchema } from "@/lib/validators";

const callbackPath = "/api/auth/callback/google";
const tokenEndpoint = "https://oauth2.googleapis.com/token";
// Never log provider response bodies, callback URLs, tokens, or raw database errors.
export class GoogleSignInError extends Error {
  constructor(readonly stage: "exchange" | "keys" | "identity", reason: string) {
    super(reason);
  }
}

export function safeErrorCode(error: unknown) {
  const e = error as { name?: unknown; code?: unknown; cause?: { code?: unknown } } | null;
  const code = e?.cause?.code ?? e?.code ?? e?.name;
  return typeof code === "string" && /^(?:ERR_(?:JWT|JWS|JWK|JOSE)_[A-Z_]+|[0-9A-Z]{5}|ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|TimeoutError|AbortError|TypeError|ZodError|SyntaxError)$/.test(code)
    ? code : "unknown";
}

const keys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"), {
  timeoutDuration: 12000,
  [customFetch]: async (url, init) => {
    const response = await fetch(url, { ...init, cache: "no-store" }).catch((error) => {
      throw new GoogleSignInError("keys", safeErrorCode(error));
    });
    if (!response.ok) throw new GoogleSignInError("keys", "HTTP " + response.status);
    return response;
  },
});
const random = () => randomBytes(32).toString("base64url");
const cookieName = process.env.NODE_ENV === "production" ? "__Host-siq-google" : "siq-google";
const cookieOptions = {
  path: "/", secure: process.env.NODE_ENV === "production", httpOnly: true, sameSite: "lax",
} as const;

export function googleConfig() {
  const clientId = process.env.AUTH_GOOGLE_ID?.trim();
  const secret = process.env.AUTH_GOOGLE_SECRET?.trim();
  const base = process.env.AUTH_URL?.trim();
  const signingKey = process.env.AUTH_SECRET?.trim();
  if (!clientId || !secret || !base || !signingKey || signingKey.length < 16) return null;
  try {
    const url = new URL(base);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null;
    return {
      origin: url.origin, redirect: url.origin + callbackPath, clientId, secret,
      key: new TextEncoder().encode(signingKey),
    };
  } catch {
    return null;
  }
}

type Config = NonNullable<ReturnType<typeof googleConfig>>;
const common = z.object({
  desktopRequest: z.string().uuid().optional(),
  invite: z.string().regex(/^[A-Z0-9_-]{0,32}$/),
  remember: z.boolean(),
  register: z.boolean(),
});
const flowSchema = z.discriminatedUnion("step", [
  common.extend({ step: z.literal("start"), state: z.string(), verifier: z.string(), nonce: z.string() }),
  common.extend({ step: z.literal("link"), userId: z.string().uuid(), email: emailSchema, googleSub: z.string() }),
]);
type Flow = z.infer<typeof flowSchema>;
type Options = z.infer<typeof common>;

export async function saveGoogleFlow(config: Config, flow: Flow) {
  const token = await new SignJWT(flow)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(config.origin).setAudience("siq-google:" + config.clientId)
    .setIssuedAt().setExpirationTime("10m").sign(config.key);
  (await cookies()).set(cookieName, token, { ...cookieOptions, maxAge: 600 });
}

export async function readGoogleFlow(config: Config) {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, config.key, {
      algorithms: ["HS256"], issuer: config.origin, audience: "siq-google:" + config.clientId,
    });
    return flowSchema.parse(payload);
  } catch {
    return null;
  }
}

export async function clearGoogleFlow() {
  (await cookies()).set(cookieName, "", { ...cookieOptions, maxAge: 0 });
}

export function returnPath(flow: Options, signedIn = false) {
  if (flow.desktopRequest) return "/desktop/sign-in/" + flow.desktopRequest;
  if (flow.invite) return "/join/" + flow.invite;
  return signedIn ? "/" : flow.register ? "/join" : "/login";
}

export async function startGoogle(config: Config, form: FormData) {
  const options = common.safeParse({
    desktopRequest: form.get("desktopRequest") ?? undefined,
    invite: String(form.get("invite") ?? "").trim().toUpperCase(),
    remember: form.get("remember") === "true",
    register: form.get("mode") === "register",
  });
  if (!options.success) return new URL("/login?google=invite", config.origin);
  const state = random(), nonce = random(), verifier = random();
  await saveGoogleFlow(config, { ...options.data, step: "start", state, nonce, verifier });
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirect,
    response_type: "code", scope: "openid email profile", prompt: "select_account",
    state, nonce, code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  }).toString();
  return url;
}

export async function getGoogleProfile(config: Config, code: string, flow: Extract<Flow, { step: "start" }>) {
  const response = await fetch(tokenEndpoint, {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12000),
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      client_id: config.clientId, client_secret: config.secret, code, code_verifier: flow.verifier,
      redirect_uri: config.redirect, grant_type: "authorization_code",
    }).toString(),
  }).catch((error) => {
    throw new GoogleSignInError("exchange", safeErrorCode(error));
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const known = z.object({ error: z.enum([
      "invalid_client", "invalid_grant", "invalid_request", "unauthorized_client", "redirect_uri_mismatch",
    ]) }).safeParse(body);
    throw new GoogleSignInError("exchange", "HTTP " + response.status + " " + (known.success ? known.data.error : "rejected"));
  }
  const token = z.object({ id_token: z.string().min(1), access_token: z.string().optional() }).safeParse(body);
  if (!token.success) throw new GoogleSignInError("exchange", "missing_id_token");
  const { id_token } = token.data;
  const { payload } = await jwtVerify(id_token, keys, {
    algorithms: ["RS256"], audience: config.clientId,
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    requiredClaims: ["exp", "iat", "sub", "nonce"],
    clockTolerance: 10,
  }).catch((error) => {
    // OIDC Core 3.1.3.7(6) permits direct TLS validation for the authorization
    // code exchange. Only use the exact response from our authenticated POST,
    // never a client-supplied token or a failed cryptographic verification.
    if (error instanceof GoogleSignInError && error.stage === "keys" && error.message === "HTTP 403" &&
        response.url === tokenEndpoint && !response.redirected && token.data.access_token &&
        process.env.NODE_TLS_REJECT_UNAUTHORIZED !== "0") {
      const header = decodeProtectedHeader(id_token);
      const direct = decodeJwt(id_token);
      const now = Math.floor(Date.now() / 1000);
      const accessHash = createHash("sha256").update(token.data.access_token).digest().subarray(0, 16).toString("base64url");
      if (header.alg !== "RS256" || !header.kid || !id_token.split(".")[2] ||
          (direct.iss !== "accounts.google.com" && direct.iss !== "https://accounts.google.com") ||
          direct.aud !== config.clientId || typeof direct.iat !== "number" || direct.iat > now + 10 ||
          direct.iat < now - 600 || typeof direct.exp !== "number" || direct.exp <= now ||
          (direct.nbf !== undefined && (typeof direct.nbf !== "number" || direct.nbf > now)) ||
          (direct.at_hash !== undefined && direct.at_hash !== accessHash)) {
        throw new GoogleSignInError("identity", "invalid_direct_claims");
      }
      return { payload: direct };
    }
    if (error instanceof GoogleSignInError) throw error;
    throw new GoogleSignInError("identity", safeErrorCode(error));
  });
  if (payload.nonce !== flow.nonce || (payload.azp !== undefined && payload.azp !== config.clientId)) {
    throw new GoogleSignInError("identity", "unexpected_claim");
  }
  const profile = z.object({
    sub: z.string().min(1).max(255), email: emailSchema, email_verified: z.literal(true),
    name: z.string().optional(),
  }).safeParse(payload);
  if (!profile.success) throw new GoogleSignInError("identity", "invalid_profile");
  return profile.data;
}

const messages = {
  exchange: "Could not exchange the Google sign-in code. Try again or use your password.",
  keys: "Could not load Google's verification keys. Please try again later.",
  identity: "Could not verify your Google identity. Use an account with a verified email.",
  account: "Could not finish signing in to siqord. Please try again.",
  failed: "Google sign-in failed. Try again or use your password.",
  expired: "Google sign-in expired. Please start again.",
  conflict: "This email is linked to a different Google account. Sign in with your password.",
  invite: "Check your invite code and try again.",
  setup: "Create the first admin account with a password before using Google.",
};

export async function googlePageProps(status: string | string[] | undefined) {
  const config = googleConfig();
  if (!config) return { googleEnabled: false };
  if (status === "link") {
    const flow = await readGoogleFlow(config);
    if (flow?.step === "link") return { googleEnabled: true, linkEmail: flow.email, linkRemember: flow.remember };
    return { googleEnabled: true, googleError: messages.expired };
  }
  const googleError = typeof status === "string" && Object.hasOwn(messages, status)
    ? messages[status as keyof typeof messages] : undefined;
  return { googleEnabled: true, googleError };
}
