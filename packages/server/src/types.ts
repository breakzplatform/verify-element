export type Channel = "sms" | "whatsapp" | "email";
export type ErrorCode =
  | "invalid_phone"
  | "invalid_email"
  | "invalid_code"
  | "expired"
  | "max_attempts"
  | "rate_limited"
  | "channel_unavailable"
  | "blocked"
  | "server_error"
  | "network_error";

export interface StartRequest {
  to: string;
  channel: Channel;
  locale?: string;
}

export interface StartResult {
  status: "pending";
  to: string;
  channel: Channel;
  retryAfter?: number;
}

export interface CheckRequest {
  to: string;
  code: string;
}

export interface CheckResult {
  status: "approved";
  to: string;
  channel: Channel;
  [key: string]: unknown;
}

export interface VerifyProvider {
  start(request: StartRequest): Promise<StartResult>;
  check(request: CheckRequest): Promise<CheckResult>;
}

export interface RateLimitStore {
  hit(key: string, windowMs: number): Promise<{ count: number; resetMs: number }>;
}

export interface RateLimitOptions {
  startIpLimit?: number;
  startIpWindowMs?: number;
  startDestinationLimit?: number;
  startDestinationWindowMs?: number;
  startDestinationIntervalMs?: number;
  checkDestinationLimit?: number;
  checkDestinationWindowMs?: number;
}
