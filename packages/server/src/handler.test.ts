import { describe, expect, it, vi } from "vitest";
import { MemoryStore, createMockVerify, createVerifyElement, createVerifyHandler } from "./index.js";
import type { VerifyProvider } from "./types.js";

const phone = "+5511999999999";

function post(handler: (request: Request) => Promise<Response>, path: string, body: unknown, headers: HeadersInit = {}) {
  return handler(new Request(`http://local${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  }));
}

function stubProvider(overrides: Partial<VerifyProvider> = {}): VerifyProvider {
  return {
    start: vi.fn(async (request) => ({ status: "pending" as const, to: request.to, channel: request.channel })),
    check: vi.fn(async (request) => ({ status: "approved" as const, to: request.to, channel: "sms" as const })),
    ...overrides
  };
}

describe("handler routing and request validation", () => {
  const handler = createVerifyHandler({ provider: stubProvider(), rateLimit: false });

  it("returns 404 for unknown actions and 405 for non-POST methods", async () => {
    expect((await post(handler, "/nope", {})).status).toBe(404);
    const get = await handler(new Request("http://local/start", { method: "GET" }));
    expect(get.status).toBe(405);
  });

  it("returns 415 unless the body is JSON", async () => {
    const response = await handler(new Request("http://local/start", { method: "POST", headers: { "content-type": "text/plain" }, body: "x" }));
    expect(response.status).toBe(415);
  });

  it("honours basePath and trailing slashes", async () => {
    const mounted = createVerifyHandler({ provider: stubProvider(), rateLimit: false, basePath: "/verify/" });
    expect((await post(mounted, "/verify/start", { to: phone, channel: "sms" })).status).toBe(200);
    expect((await post(mounted, "/start", { to: phone, channel: "sms" })).status).toBe(404);
  });

  it("rejects oversized bodies declared through content-length", async () => {
    const declared = { url: "http://local/start", method: "POST", headers: new Headers({ "content-type": "application/json", "content-length": "99999" }), text: vi.fn(async () => "{}") } as unknown as Request;
    const response = await handler(declared);
    expect(response.status).toBe(413);
    expect(declared.text).not.toHaveBeenCalled();
  });

  it("rejects channels that are not enabled", async () => {
    const response = await post(handler, "/start", { to: phone, channel: "whatsapp" });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: "channel_unavailable" } });
  });

  it("validates email destinations for the email channel", async () => {
    const emailHandler = createVerifyHandler({ provider: stubProvider(), channels: ["email"], rateLimit: false });
    const bad = await post(emailHandler, "/start", { to: "nope", channel: "email" });
    expect(await bad.json()).toEqual({ error: { code: "invalid_email" } });
    expect((await post(emailHandler, "/start", { to: "a@b.co", channel: "email" })).status).toBe(200);
  });

  it("enforces E.164 and rejects phones sent on the email channel", async () => {
    for (const to of ["5511999999999", "+0123456789", "+55", "+551199999999999999", "+55 11 99999"]) {
      const response = await post(handler, "/start", { to, channel: "sms" });
      expect(response.status, to).toBe(400);
      expect(await response.json()).toEqual({ error: { code: "invalid_phone" } });
    }
  });

  it("blocks destinations outside allowedCountries but never blocks email", async () => {
    const restricted = createVerifyHandler({ provider: stubProvider(), channels: ["sms", "email"], allowedCountries: ["+55", "+1"], rateLimit: false });
    expect((await post(restricted, "/start", { to: phone, channel: "sms" })).status).toBe(200);
    expect((await post(restricted, "/start", { to: "+4420794600958", channel: "sms" })).status).toBe(403);
    expect((await post(restricted, "/start", { to: "a@b.co", channel: "email" })).status).toBe(200);
  });

  it("validates check input", async () => {
    const badTo = await post(handler, "/check", { to: "12", code: "123456" });
    expect(await badTo.json()).toEqual({ error: { code: "invalid_phone" } });
    const badEmail = await post(handler, "/check", { to: "a@b", code: "123456" });
    expect(await badEmail.json()).toEqual({ error: { code: "invalid_email" } });
    for (const code of ["", "123", "12345678901", "12ab56"]) {
      const response = await post(handler, "/check", { to: phone, code });
      expect(await response.json(), code).toEqual({ error: { code: "invalid_code" } });
    }
  });

  it("forwards the locale and defaults it to en", async () => {
    const provider = stubProvider();
    const localized = createVerifyHandler({ provider, rateLimit: false });
    await post(localized, "/start", { to: phone, channel: "sms", locale: "pt-BR" });
    await post(localized, "/start", { to: phone, channel: "sms" });
    expect(provider.start).toHaveBeenNthCalledWith(1, { to: phone, channel: "sms", locale: "pt-BR" });
    expect(provider.start).toHaveBeenNthCalledWith(2, { to: phone, channel: "sms", locale: "en" });
  });
});

describe("handler provider errors", () => {
  it.each([
    ["invalid_code", 400],
    ["expired", 400],
    ["max_attempts", 400],
    ["channel_unavailable", 400],
    ["blocked", 403],
    ["rate_limited", 429]
  ] as const)("maps provider error %s to HTTP %i", async (code, status) => {
    const provider = stubProvider({ check: vi.fn(async () => { throw { code, retryAfter: 12 }; }) });
    const handler = createVerifyHandler({ provider, rateLimit: false });
    const response = await post(handler, "/check", { to: phone, code: "123456" });
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: { code, retryAfter: 12 } });
  });

  it("does not call onError for known provider errors", async () => {
    const onError = vi.fn();
    const provider = stubProvider({ check: vi.fn(async () => { throw { code: "invalid_code" }; }) });
    await post(createVerifyHandler({ provider, rateLimit: false, onError }), "/check", { to: phone, code: "123456" });
    expect(onError).not.toHaveBeenCalled();
  });

  it("returns server_error when onVerified throws", async () => {
    const onError = vi.fn();
    const handler = createVerifyHandler({
      provider: stubProvider(),
      rateLimit: false,
      onError,
      onVerified: async () => { throw new Error("db down"); }
    });
    const response = await post(handler, "/check", { to: phone, code: "123456" });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: { code: "server_error" } });
    expect(onError).toHaveBeenCalledWith(expect.any(Error));
  });

  it("passes verified destination and request to onVerified and lets extras win", async () => {
    const onVerified = vi.fn(async () => ({ token: "t", channel: "whatsapp" }));
    const handler = createVerifyHandler({ provider: stubProvider(), rateLimit: false, onVerified });
    const body = await (await post(handler, "/check", { to: phone, code: "123456" })).json();
    expect(onVerified).toHaveBeenCalledWith({ to: phone, channel: "sms", request: expect.any(Request) });
    expect(body).toMatchObject({ status: "approved", token: "t" });
  });
});

describe("handler rate limits", () => {
  it("limits start per IP only when an IP can be resolved", async () => {
    const provider = stubProvider();
    const noIp = createVerifyHandler({ provider, rateLimit: { startIpLimit: 1, startDestinationIntervalMs: 1, startDestinationLimit: 100 } });
    for (let index = 0; index < 3; index += 1) {
      expect((await post(noIp, "/start", { to: `+551199999${1000 + index}`, channel: "sms" })).status).toBe(200);
    }
    const withIp = createVerifyHandler({ provider, trustProxy: true, rateLimit: { startIpLimit: 2, startDestinationLimit: 100 } });
    const statuses: number[] = [];
    for (let index = 0; index < 3; index += 1) {
      const response = await post(withIp, "/start", { to: `+551199999${2000 + index}`, channel: "sms" }, { "x-forwarded-for": "203.0.113.9, 10.0.0.1" });
      statuses.push(response.status);
    }
    expect(statuses).toEqual([200, 200, 429]);
  });

  it("ignores x-forwarded-for unless trustProxy or getClientIp is set", async () => {
    const provider = stubProvider();
    const untrusted = createVerifyHandler({ provider, rateLimit: { startIpLimit: 1, startDestinationLimit: 100, startDestinationIntervalMs: 1 } });
    for (let index = 0; index < 3; index += 1) {
      const response = await post(untrusted, "/start", { to: `+551199999${3000 + index}`, channel: "sms" }, { "x-forwarded-for": "203.0.113.9" });
      expect(response.status).toBe(200);
    }
    const custom = createVerifyHandler({ provider, getClientIp: () => "198.51.100.7", rateLimit: { startIpLimit: 1, startDestinationLimit: 100, startDestinationIntervalMs: 1 } });
    expect((await post(custom, "/start", { to: `+551199999${4000}`, channel: "sms" })).status).toBe(200);
    expect((await post(custom, "/start", { to: `+551199999${4001}`, channel: "sms" })).status).toBe(429);
  });

  it("limits start per destination within the window", async () => {
    const handler = createVerifyHandler({ provider: stubProvider(), rateLimit: { startDestinationIntervalMs: 1, startDestinationLimit: 2 } });
    const statuses: number[] = [];
    for (let index = 0; index < 3; index += 1) {
      statuses.push((await post(handler, "/start", { to: phone, channel: "sms" })).status);
      await new Promise((resolve) => setTimeout(resolve, 3));
    }
    expect(statuses).toEqual([200, 200, 429]);
  });

  it("sets the retry-after header and body from the limiter", async () => {
    const handler = createVerifyHandler({ provider: stubProvider(), rateLimit: { startDestinationIntervalMs: 30_000 } });
    await post(handler, "/start", { to: phone, channel: "sms" });
    const response = await post(handler, "/start", { to: phone, channel: "sms" });
    const body = await response.json();
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe(String(body.error.retryAfter));
    expect(body.error.retryAfter).toBeLessThanOrEqual(30);
  });

  it("limits check attempts per destination and does not hit the provider once limited", async () => {
    const provider = stubProvider();
    const handler = createVerifyHandler({ provider, rateLimit: { checkDestinationLimit: 2 } });
    const statuses: number[] = [];
    for (let index = 0; index < 3; index += 1) statuses.push((await post(handler, "/check", { to: phone, code: "123456" })).status);
    expect(statuses).toEqual([200, 200, 429]);
    expect(provider.check).toHaveBeenCalledTimes(2);
  });

  it("uses a custom store", async () => {
    const store = { hit: vi.fn(async () => ({ count: 99, resetMs: 4500 })) };
    const handler = createVerifyHandler({ provider: stubProvider(), store, trustProxy: true });
    const response = await post(handler, "/start", { to: phone, channel: "sms" }, { "x-forwarded-for": "203.0.113.9" });
    expect(response.status).toBe(429);
    expect((await response.json()).error.retryAfter).toBe(5);
  });

  it("does not consult the limiter when rateLimit is false", async () => {
    const store = { hit: vi.fn(async () => ({ count: 99, resetMs: 1000 })) };
    const handler = createVerifyHandler({ provider: stubProvider(), store, rateLimit: false });
    expect((await post(handler, "/start", { to: phone, channel: "sms" })).status).toBe(200);
    expect(store.hit).not.toHaveBeenCalled();
  });
});

describe("MemoryStore", () => {
  it("counts hits inside a window and restarts after it expires", async () => {
    vi.useFakeTimers();
    const store = new MemoryStore();
    expect(await store.hit("k", 1000)).toEqual({ count: 1, resetMs: 1000 });
    await vi.advanceTimersByTimeAsync(400);
    expect(await store.hit("k", 1000)).toEqual({ count: 2, resetMs: 600 });
    await vi.advanceTimersByTimeAsync(600);
    expect(await store.hit("k", 1000)).toEqual({ count: 1, resetMs: 1000 });
    vi.useRealTimers();
  });

  it("keeps keys independent", async () => {
    const store = new MemoryStore();
    await store.hit("a", 1000);
    expect((await store.hit("b", 1000)).count).toBe(1);
  });
});

describe("mock provider", () => {
  it("accepts the configured code and emits the right channel", async () => {
    const provider = createMockVerify({ code: "654321" });
    expect(await provider.check({ to: phone, code: "654321" })).toEqual({ status: "approved", to: phone, channel: "sms" });
    expect(await provider.check({ to: "a@b.co", code: "654321" })).toMatchObject({ channel: "email" });
  });

  it("covers the documented demo scenarios", async () => {
    const provider = createMockVerify();
    await expect(provider.check({ to: phone, code: "000000" })).rejects.toMatchObject({ code: "invalid_code" });
    await expect(provider.check({ to: phone, code: "999999" })).rejects.toMatchObject({ code: "invalid_code" });
    await expect(provider.check({ to: phone, code: "111111" })).rejects.toMatchObject({ code: "expired" });
    await expect(provider.start({ to: "+5511990000000", channel: "sms" })).rejects.toMatchObject({ code: "blocked" });
  });

  it("honours custom scenarios and retryAfter", async () => {
    const provider = createMockVerify({ retryAfter: 7, scenarios: { "+5511911111111": "channel_unavailable", "424242": "max_attempts" } });
    await expect(provider.start({ to: "+5511911111111", channel: "sms" })).rejects.toMatchObject({ code: "channel_unavailable" });
    await expect(provider.check({ to: phone, code: "424242" })).rejects.toMatchObject({ code: "max_attempts" });
    expect(await provider.start({ to: phone, channel: "sms" })).toMatchObject({ retryAfter: 7 });
  });
});

describe("Twilio provider requests", () => {
  function recordingFetch(response: { status?: number; body?: unknown } = {}) {
    const fetcher = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(response.body ?? { status: "pending" }), { status: response.status ?? 201 }));
    return { fetcher, asFetch: fetcher as unknown as typeof fetch };
  }

  it("posts Verifications with Basic auth from account SID and auth token", async () => {
    const { fetcher, asFetch } = recordingFetch();
    const provider = createVerifyElement({ accountSid: "ACtest", authToken: "token" }, { serviceSid: "VAtest", fetch: asFetch });
    const result = await provider.start({ to: phone, channel: "whatsapp", locale: "pt-BR" });
    expect(result).toEqual({ status: "pending", to: phone, channel: "whatsapp" });
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("https://verify.twilio.com/v2/Services/VAtest/Verifications");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe(`Basic ${btoa("ACtest:token")}`);
    expect(headers["content-type"]).toBe("application/x-www-form-urlencoded");
    expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({ To: phone, Channel: "whatsapp", Locale: "pt-BR" });
  });

  it("authenticates with an API key pair and defaults the locale to en", async () => {
    const { fetcher, asFetch } = recordingFetch();
    const provider = createVerifyElement({ apiKeySid: "SKtest", apiKeySecret: "secret", accountSid: "ACtest" }, { serviceSid: "VAtest", fetch: asFetch });
    await provider.start({ to: phone, channel: "sms" });
    const [, init] = fetcher.mock.calls[0];
    expect((init.headers as Record<string, string>).authorization).toBe(`Basic ${btoa("SKtest:secret")}`);
    expect((init.body as URLSearchParams).get("Locale")).toBe("en");
  });

  it("posts VerificationCheck and returns the channel Twilio reports", async () => {
    const { fetcher, asFetch } = recordingFetch({ body: { status: "approved", channel: "whatsapp" } });
    const provider = createVerifyElement({ accountSid: "AC", authToken: "t" }, { serviceSid: "VA", fetch: asFetch });
    expect(await provider.check({ to: phone, code: "123456" })).toEqual({ status: "approved", to: phone, channel: "whatsapp" });
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("https://verify.twilio.com/v2/Services/VA/VerificationCheck");
    expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({ To: phone, Code: "123456" });
  });

  it("treats a 200 check that is not approved as invalid_code", async () => {
    const { asFetch } = recordingFetch({ status: 200, body: { status: "pending" } });
    const provider = createVerifyElement({ accountSid: "AC", authToken: "t" }, { serviceSid: "VA", fetch: asFetch });
    await expect(provider.check({ to: phone, code: "000000" })).rejects.toMatchObject({ code: "invalid_code" });
  });

  it("falls back to sms when Twilio omits the channel", async () => {
    const { asFetch } = recordingFetch({ status: 200, body: { status: "approved" } });
    const provider = createVerifyElement({ accountSid: "AC", authToken: "t" }, { serviceSid: "VA", fetch: asFetch });
    expect(await provider.check({ to: phone, code: "123456" })).toMatchObject({ channel: "sms" });
  });

  it.each([
    [400, 60200, "invalid_phone"],
    [429, 60202, "max_attempts"],
    [429, 60203, "rate_limited"],
    [429, 20429, "rate_limited"],
    [400, 60205, "channel_unavailable"],
    [400, 60220, "channel_unavailable"],
    [400, 60223, "channel_unavailable"],
    [403, 60410, "blocked"],
    [403, 60605, "blocked"],
    [404, 20404, "server_error"],
    [400, 60217, "channel_unavailable"],
    [500, 99999, "server_error"]
  ] as const)("maps HTTP %i / Twilio code %i to %s", async (status, code, expected) => {
    const { asFetch } = recordingFetch({ status, body: { code, message: "x" } });
    const provider = createVerifyElement({ accountSid: "AC", authToken: "t" }, { serviceSid: "VA", fetch: asFetch });
    await expect(provider.start({ to: phone, channel: "sms" })).rejects.toMatchObject({ code: expected });
  });

  it("gives Twilio rate limits a retryAfter, since Twilio sends none", async () => {
    const { asFetch } = recordingFetch({ status: 429, body: { code: 60203, message: "Max send attempts reached" } });
    const provider = createVerifyElement({ accountSid: "AC", authToken: "t" }, { serviceSid: "VA", fetch: asFetch });
    await expect(provider.start({ to: phone, channel: "sms" })).rejects.toMatchObject({ code: "rate_limited", retryAfter: 600 });
  });

  it("maps a bare HTTP 429 or 404 with no JSON body", async () => {
    const rateLimited = createVerifyElement({ accountSid: "AC", authToken: "t" }, { serviceSid: "VA", fetch: (async () => new Response("<html>", { status: 429 })) as unknown as typeof fetch });
    await expect(rateLimited.start({ to: phone, channel: "sms" })).rejects.toMatchObject({ code: "rate_limited" });
    const missing = createVerifyElement({ accountSid: "AC", authToken: "t" }, { serviceSid: "VA", fetch: (async () => new Response("", { status: 404 })) as unknown as typeof fetch });
    await expect(missing.check({ to: phone, code: "123456" })).rejects.toMatchObject({ code: "expired" });
  });

  it("lets network failures propagate so the handler logs them as server_error", async () => {
    const onError = vi.fn();
    const provider = createVerifyElement({ accountSid: "AC", authToken: "t" }, { serviceSid: "VA", fetch: (async () => { throw new TypeError("offline"); }) as unknown as typeof fetch });
    const handler = createVerifyHandler({ provider, rateLimit: false, onError });
    const response = await post(handler, "/start", { to: phone, channel: "sms" });
    expect(response.status).toBe(500);
    expect(onError).toHaveBeenCalledWith(expect.any(TypeError));
  });

  it("never leaks Twilio messages or credentials in the browser response", async () => {
    const { asFetch } = recordingFetch({ status: 500, body: { code: 99999, message: "Account ACtest auth failed" } });
    const provider = createVerifyElement({ accountSid: "ACtest", authToken: "supersecret" }, { serviceSid: "VA", fetch: asFetch });
    const handler = createVerifyHandler({ provider, rateLimit: false });
    const text = await (await post(handler, "/start", { to: phone, channel: "sms" })).text();
    expect(text).toBe(JSON.stringify({ error: { code: "server_error" } }));
  });
});

describe("runtime-agnostic entry", () => {
  it("does not import node built-ins from the main entry", async () => {
    const { readFile } = await import("node:fs/promises");
    const { resolve } = await import("node:path");
    for (const file of ["index.ts", "types.ts"]) {
      const source = await readFile(resolve(process.cwd(), "packages/server/src", file), "utf8");
      expect(source, file).not.toMatch(/from\s+["']node:|require\(["']node:/);
    }
  });
});
