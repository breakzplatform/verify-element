export type Channel = "sms" | "whatsapp" | "email";
export type Step = "identify" | "code" | "verified";
export type Locale = "en" | "pt-BR";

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
  locale: Locale;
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

export interface VerifyTransport {
  start(request: StartRequest): Promise<StartResult>;
  check(request: CheckRequest): Promise<CheckResult>;
}

export type MessageDictionary = Record<string, string>;
export type MessageOverrides = Partial<Record<Locale, Partial<MessageDictionary>>>;

export interface VerifyElementErrorDetail {
  code: ErrorCode;
  step: Step;
  retryAfter?: number;
}

export interface SentDetail {
  to: string;
  channel: Channel;
  retryAfter?: number;
}

export interface VerifiedDetail {
  to: string;
  channel: Channel;
  result: CheckResult;
}

/**
 * Formats the national part of a phone number as it is typed, and suggests a placeholder for a
 * country. The built-in one covers Brazil and the NANP; `@verify-element/core/libphonenumber`
 * covers every country, or pass your own.
 */
export interface PhoneFormat {
  format(national: string, iso: string): string;
  placeholder?(iso: string): string | undefined;
}
