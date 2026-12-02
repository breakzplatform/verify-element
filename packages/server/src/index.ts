import type { Channel, CheckResult, ErrorCode, RateLimitOptions, RateLimitStore, StartResult, VerifyProvider } from "./types.js";
export type * from "./types.js";

const e164Pattern = /^\+[1-9]\d{7,14}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const codePattern = /^\d{4,10}$/;
const defaultRateLimit: Required<RateLimitOptions> = {
  startIpLimit: 10,
  startIpWindowMs: 60 * 60 * 1000,
  startDestinationLimit: 5,
  startDestinationWindowMs: 60 * 60 * 1000,
  startDestinationIntervalMs: 30 * 1000,
  checkDestinationLimit: 10,
  checkDestinationWindowMs: 15 * 60 * 1000
};

export class MemoryStore implements RateLimitStore {
  private entries = new Map<string, { count: number; resetAt: number }>();

  async hit(key: string, windowMs: number) {
    const now = Date.now();
    if (this.entries.size > 10000) this.sweep(now);
    const current = this.entries.get(key);
    if (!current || current.resetAt <= now) {
      const resetAt = now + windowMs;
      this.entries.set(key, { count: 1, resetAt });
      return { count: 1, resetMs: windowMs };
    }
    current.count += 1;
    return { count: current.count, resetMs: current.resetAt - now };
  }

  private sweep(now: number) {
    for (const [key, entry] of this.entries) {
      if (entry.resetAt <= now) this.entries.delete(key);
    }
  }
}

export function createMockVerify(options: { code?: string; latencyMs?: number; retryAfter?: number; scenarios?: Record<string, ErrorCode> } = {}): VerifyProvider {
  const code = options.code ?? "123456";
  const attempts = new Map<string, { count: number; resetAt: number }>();
  const wait = () => options.latencyMs ? new Promise((resolve) => setTimeout(resolve, options.latencyMs)) : Promise.resolve();
  return {
    async start(request) {
      await wait();
      const scenario = options.scenarios?.[request.to];
      if (scenario) throw error(scenario);
      if (request.to.endsWith("0000")) throw error("blocked");
      const now = Date.now();
      const current = attempts.get(request.to);
      const next = !current || current.resetAt <= now ? { count: 1, resetAt: now + 60_000 } : { count: current.count + 1, resetAt: current.resetAt };
      attempts.set(request.to, next);
      if (next.count >= 3) throw error("rate_limited", Math.max(1, Math.ceil((next.resetAt - now) / 1000)));
      return { status: "pending", to: request.to, channel: request.channel, retryAfter: options.retryAfter ?? 30 };
    },
    async check(request) {
      await wait();
      const scenario = options.scenarios?.[request.code] ?? options.scenarios?.[request.to];
      if (scenario) throw error(scenario);
      if (request.code === "111111") throw error("expired");
      if (request.code === "000000") throw error("invalid_code");
      if (request.code !== code) throw error("invalid_code");
      return { status: "approved", to: request.to, channel: request.to.includes("@") ? "email" : "sms" };
    }
  };
}

export function createVerifyElement(
  auth: { accountSid: string; authToken: string } | { apiKeySid: string; apiKeySecret: string; accountSid: string },
  options: { serviceSid: string; fetch?: typeof fetch }
): VerifyProvider {
  const fetcher = options.fetch ?? fetch;
  const username = "authToken" in auth ? auth.accountSid : auth.apiKeySid;
  const password = "authToken" in auth ? auth.authToken : auth.apiKeySecret;
  const authorization = `Basic ${btoa(`${username}:${password}`)}`;
  const baseUrl = `https://verify.twilio.com/v2/Services/${options.serviceSid}`;
  async function twilioPost(path: string, body: URLSearchParams) {
    const response = await fetcher(`${baseUrl}/${path}`, {
      method: "POST",
      headers: { authorization, "content-type": "application/x-www-form-urlencoded" },
      body
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw twilioError(path, response.status, json);
    return json as Record<string, unknown>;
  }
  return {
    async start(request) {
      await twilioPost("Verifications", new URLSearchParams({ To: request.to, Channel: request.channel, Locale: request.locale ?? "en" }));
      return { status: "pending", to: request.to, channel: request.channel };
    },
    async check(request) {
      const json = await twilioPost("VerificationCheck", new URLSearchParams({ To: request.to, Code: request.code }));
      if (json.status !== "approved") throw error("invalid_code");
      return { status: "approved", to: request.to, channel: String(json.channel ?? "sms") as Channel };
    }
  };
}

export function createVerifyHandler(options: {
  provider: VerifyProvider;
  channels?: Channel[];
  allowedCountries?: string[];
  rateLimit?: RateLimitOptions | false;
  store?: RateLimitStore;
  getClientIp?: (request: Request) => string | undefined;
  trustProxy?: boolean;
  onVerified?: (input: { to: string; channel: Channel; request: Request }) => Promise<object | void>;
  onError?: (error: unknown) => void;
  basePath?: string;
}) {
  const channels = options.channels ?? ["sms"];
  const rateLimit = options.rateLimit === false ? false : { ...defaultRateLimit, ...options.rateLimit };
  const store = options.store ?? new MemoryStore();
  const basePath = options.basePath?.replace(/\/$/, "") ?? "";

  return async function handler(request: Request): Promise<Response> {
    try {
      const url = new URL(request.url);
      const action = url.pathname.slice(basePath.length).replace(/^\/+/, "");
      if (!["start", "check"].includes(action)) return json({ error: { code: "server_error" } }, 404);
      if (request.method !== "POST") return json({ error: { code: "server_error" } }, 405);
      if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return json({ error: { code: "server_error" } }, 415);
      const body = await readJson(request);
      if (action === "start") return start(request, body);
      return check(request, body);
    } catch (caught) {
      const code = toErrorCode(caught);
      if (code === "server_error") options.onError?.(caught);
      return json({ error: { code } }, (caught as { status?: number }).status ?? (code === "server_error" ? 500 : 400));
    }
  };

  async function start(request: Request, body: Record<string, unknown>) {
    const to = String(body.to ?? "");
    const channel = String(body.channel ?? "") as Channel;
    if (!channels.includes(channel)) return errorResponse("channel_unavailable", 400);
    if (channel === "email" ? !emailPattern.test(to) : !e164Pattern.test(to)) return errorResponse(channel === "email" ? "invalid_email" : "invalid_phone", 400);
    if (options.allowedCountries?.length && channel !== "email" && !options.allowedCountries.some((prefix) => to.startsWith(prefix))) return errorResponse("blocked", 403);
    if (rateLimit) {
      const ip = clientIp(request);
      if (ip) {
        const limited = await limit(store, `start:ip:${ip}`, rateLimit.startIpWindowMs, rateLimit.startIpLimit);
        if (limited) return rateLimited(limited);
      }
      const interval = await limit(store, `start:min:${to}`, rateLimit.startDestinationIntervalMs, 1);
      if (interval) return rateLimited(interval);
      const destination = await limit(store, `start:to:${to}`, rateLimit.startDestinationWindowMs, rateLimit.startDestinationLimit);
      if (destination) return rateLimited(destination);
    }
    try {
      return json(await options.provider.start({ to, channel, locale: String(body.locale ?? "en") }));
    } catch (caught) {
      return providerError(caught, options.onError);
    }
  }

  async function check(request: Request, body: Record<string, unknown>) {
    const to = String(body.to ?? "");
    const code = String(body.code ?? "");
    if (!e164Pattern.test(to) && !emailPattern.test(to)) return errorResponse(to.includes("@") ? "invalid_email" : "invalid_phone", 400);
    if (!codePattern.test(code)) return errorResponse("invalid_code", 400);
    if (rateLimit) {
      const limited = await limit(store, `check:to:${to}`, rateLimit.checkDestinationWindowMs, rateLimit.checkDestinationLimit);
      if (limited) return rateLimited(limited);
    }
    try {
      const result = await options.provider.check({ to, code });
      const extra = await options.onVerified?.({ to: result.to, channel: result.channel, request });
      return json({ ...result, ...(extra ?? {}) } satisfies CheckResult);
    } catch (caught) {
      return providerError(caught, options.onError);
    }
  }

  function clientIp(request: Request) {
    if (options.getClientIp) return options.getClientIp(request);
    if (options.trustProxy) return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    return undefined;
  }
}

async function readJson(request: Request) {
  const contentLength = Number.parseInt(request.headers.get("content-length") ?? "", 10);
  if (Number.isFinite(contentLength) && contentLength > 2048) throw httpError("server_error", 413);
  const text = await request.text();
  if (text.length > 2048) throw httpError("server_error", 413);
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw httpError("server_error", 400);
  }
}

async function limit(store: RateLimitStore, key: string, windowMs: number, countLimit: number) {
  const hit = await store.hit(key, windowMs);
  if (hit.count > countLimit) return Math.max(1, Math.ceil(hit.resetMs / 1000));
  return 0;
}

function rateLimited(retryAfter: number) {
  return json({ error: { code: "rate_limited", retryAfter } }, 429, { "retry-after": String(retryAfter) });
}

function providerError(caught: unknown, onError?: (error: unknown) => void) {
  const payload = caught as { code?: ErrorCode; retryAfter?: number };
  if (!payload.code) {
    onError?.(caught);
    return json({ error: { code: "server_error" } }, 500);
  }
  const status = payload.code === "rate_limited" ? 429 : payload.code === "blocked" ? 403 : 400;
  return json({ error: { code: payload.code ?? "server_error", retryAfter: payload.retryAfter } }, status);
}

function errorResponse(code: ErrorCode, status: number) {
  return json({ error: { code } }, status);
}

function twilioError(path: string, status: number, json: Record<string, unknown>) {
  const code = Number(json.code);
  if (code === 60200) return error("invalid_phone");
  if (code === 60202) return error("max_attempts");
  // Twilio sends no Retry-After: 60203 locks the number for the 10-minute life of the verification.
  if (code === 60203) return error("rate_limited", 600);
  if (code === 20429 || status === 429) return error("rate_limited", 60);
  if ([60205, 60217, 60220, 60223].includes(code)) return error("channel_unavailable");
  if (code === 60410 || code === 60605) return error("blocked");
  // A 404 on VerificationCheck means no pending verification (expired or already used); on Verifications it means the Service SID is wrong.
  if (path === "VerificationCheck" && (code === 20404 || status === 404)) return error("expired");
  return error("server_error");
}

function toErrorCode(caught: unknown): ErrorCode {
  return (caught as { code?: ErrorCode }).code ?? "server_error";
}

function error(code: ErrorCode, retryAfter?: number) {
  return { code, retryAfter };
}

function httpError(code: ErrorCode, status: number) {
  return { code, status };
}

function json(body: unknown, status = 200, headers: HeadersInit = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers }
  });
}
