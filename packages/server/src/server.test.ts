import { createServer, request as nodeRequest } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { createMockVerify, createVerifyElement, createVerifyHandler } from "./index.js";
import { toNodeListener } from "./node.js";

function request(path: string, body: unknown, handler = createVerifyHandler({ provider: createMockVerify(), channels: ["sms", "email"] })) {
  return handler(new Request(`http://local${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  }));
}

function rawRequest(path: string, body: string, handler = createVerifyHandler({ provider: createMockVerify(), channels: ["sms", "email"] }), headers: HeadersInit = {}) {
  return handler(new Request(`http://local${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body
  }));
}

describe("server handler", () => {
  it("validates start input", async () => {
    const response = await request("/start", { to: "123", channel: "sms" });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: "invalid_phone" } });
  });

  it("maps provider results and merges onVerified data", async () => {
    const handler = createVerifyHandler({
      provider: createMockVerify(),
      channels: ["sms"],
      rateLimit: false,
      onVerified: async () => ({ token: "signed" })
    });
    const response = await request("/check", { to: "+5511999999999", code: "123456" }, handler);
    expect(await response.json()).toMatchObject({ status: "approved", token: "signed" });
  });

  it("applies rate limits with retryAfter", async () => {
    const handler = createVerifyHandler({
      provider: createMockVerify(),
      channels: ["sms"],
      rateLimit: { startDestinationIntervalMs: 30000 },
      trustProxy: true
    });
    await request("/start", { to: "+5511999999999", channel: "sms" }, handler);
    const response = await request("/start", { to: "+5511999999999", channel: "sms" }, handler);
    const body = await response.json();
    expect(response.status).toBe(429);
    expect(body.error.code).toBe("rate_limited");
    expect(body.error.retryAfter).toBeGreaterThan(0);
  });

  it("returns 400 for invalid JSON and 413 for oversized bodies", async () => {
    const invalid = await rawRequest("/start", "{");
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({ error: { code: "server_error" } });

    const oversizedByBody = await rawRequest("/start", JSON.stringify({ value: "x".repeat(2049) }));
    expect(oversizedByBody.status).toBe(413);
  });

  it("logs unknown provider errors and returns server_error", async () => {
    const onError = vi.fn();
    const handler = createVerifyHandler({
      provider: {
        start: vi.fn(async () => {
          throw new TypeError("fetch failed");
        }),
        check: vi.fn()
      },
      channels: ["sms"],
      rateLimit: false,
      onError
    });
    const response = await request("/start", { to: "+5511999999999", channel: "sms" }, handler);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: { code: "server_error" } });
    expect(onError).toHaveBeenCalledWith(expect.any(TypeError));
  });

  it("mock start limit resets after its window and code 111111 expires", async () => {
    vi.useFakeTimers();
    const provider = createMockVerify();
    await provider.start({ to: "+5511999999999", channel: "sms" });
    await provider.start({ to: "+5511999999999", channel: "sms" });
    await expect(provider.start({ to: "+5511999999999", channel: "sms" })).rejects.toMatchObject({ code: "rate_limited", retryAfter: 60 });
    await vi.advanceTimersByTimeAsync(60_000);
    await expect(provider.start({ to: "+5511999999999", channel: "sms" })).resolves.toMatchObject({ status: "pending" });
    await expect(provider.check({ to: "+5511999999999", code: "111111" })).rejects.toMatchObject({ code: "expired" });
    vi.useRealTimers();
  });
});

describe("Twilio provider", () => {
  it("maps Twilio errors", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ code: 60202 }), { status: 400 }));
    const provider = createVerifyElement({ accountSid: "AC", authToken: "secret" }, { serviceSid: "VA", fetch: fetcher as unknown as typeof fetch });
    await expect(provider.start({ to: "+5511999999999", channel: "sms" })).rejects.toMatchObject({ code: "max_attempts" });
  });

  it("maps Twilio JSON error codes 20429 and 20404", async () => {
    const rateLimitedFetch = vi.fn(async () => new Response(JSON.stringify({ code: 20429 }), { status: 400 }));
    const expiredFetch = vi.fn(async () => new Response(JSON.stringify({ code: 20404 }), { status: 400 }));
    await expect(createVerifyElement({ accountSid: "AC", authToken: "secret" }, { serviceSid: "VA", fetch: rateLimitedFetch as unknown as typeof fetch }).start({ to: "+5511999999999", channel: "sms" })).rejects.toMatchObject({ code: "rate_limited" });
    await expect(createVerifyElement({ accountSid: "AC", authToken: "secret" }, { serviceSid: "VA", fetch: expiredFetch as unknown as typeof fetch }).check({ to: "+5511999999999", code: "123456" })).rejects.toMatchObject({ code: "expired" });
  });

  it("treats a 404 on start as a wrong Service SID, not an expired code", async () => {
    const notFoundFetch = vi.fn(async () => new Response(JSON.stringify({ code: 20404 }), { status: 404 }));
    const provider = createVerifyElement({ accountSid: "AC", authToken: "secret" }, { serviceSid: "VA", fetch: notFoundFetch as unknown as typeof fetch });
    await expect(provider.start({ to: "+5511999999999", channel: "sms" })).rejects.toMatchObject({ code: "server_error" });
  });

  it("maps a missing email integration (60217) to channel_unavailable", async () => {
    const noMailerFetch = vi.fn(async () => new Response(JSON.stringify({ code: 60217 }), { status: 400 }));
    const provider = createVerifyElement({ accountSid: "AC", authToken: "secret" }, { serviceSid: "VA", fetch: noMailerFetch as unknown as typeof fetch });
    await expect(provider.start({ to: "you@example.com", channel: "email" })).rejects.toMatchObject({ code: "channel_unavailable" });
  });
});

describe("node adapter", () => {
  it("round-trips through node:http", async () => {
    const handler = createVerifyHandler({ provider: createMockVerify(), channels: ["sms"], rateLimit: false });
    const server = createServer(toNodeListener(handler));
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("missing port");
    const status = await new Promise<number>((resolve, reject) => {
      const request = nodeRequest({
        hostname: "127.0.0.1",
        port: address.port,
        path: "/start",
        method: "POST",
        headers: { "content-type": "application/json" }
      }, (response) => {
        response.resume();
        response.on("end", () => resolve(response.statusCode ?? 0));
      });
      request.on("error", reject);
      request.end(JSON.stringify({ to: "+5511999999999", channel: "sms" }));
    });
    server.close();
    expect(status).toBe(200);
  });
});
