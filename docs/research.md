# Prior art research (2026-10-11)

Question: is there a drop-in, framework-agnostic, provider-agnostic phone + code UI for Twilio Verify (or similar) we should use or contribute to instead of building one?

**Verdict: no.** Nothing covers the full flow (country picker + E.164 + channel choice + code entry + resend cooldown + WebOTP) as a framework-free custom element without tying you to an auth vendor. Building a small one is justified. The closest parts are listed below; contributing to them would not produce the component we need.

## Twilio's own offerings
- No web UI component or `@twilio/verify-*` UI package. Verify is API-only on the web.
- Samples (`TwilioDevEd/verify-v2-quickstart-node`, `twilio-samples/sms-phone-verification-python`, `twilio-labs/function-templates` verify pages): MIT, full-stack demos with throwaway HTML, not reusable.
- `twilio/twilio-verify-passkeys-web`: WebAuthn client only (passkeys), different problem.
- Twilio Paste: React design system, raw inputs only.

## Comparable open source
| Project | Covers | Framework | License | Notes |
|---|---|---|---|---|
| input-otp (guilhermerodz) | OTP entry (single hidden input, visual slots) | React | MIT | ~2.5 KB gz, active (shadcn/ui). Good a11y pattern, no phone/cooldown. |
| react-otp-input | OTP boxes (one input per digit) | React | MIT | Split inputs: weaker a11y and autofill. |
| intl-tel-input | Country picker, formatting, E.164 validation | Vanilla (+React/Vue wrappers) | MIT | Very active; validation utils ~70 KB gz lazy. No OTP step. Best candidate if a host wants full libphonenumber validation (our `validatePhone` hook allows plugging it). |
| libphonenumber-js / react-phone-number-input | Parsing/validation; React phone input | JS / React | MIT | 80–145 KB with metadata. |
| Web Awesome `<wa-otp-input>` (ex-Shoelace) | OTP input only | Lit custom element | MIT/commercial | No phone input. |
| Ionic `ion-input-otp` | OTP input only | Web component (Ionic) | MIT | Needs Ionic. |
| @philnash/web-otp-input | WebOTP experiment | Custom element | — | Inactive. |
| Stytch / Clerk / Supabase Auth UI / FirebaseUI / Ory Elements | Complete auth UIs incl. phone | various | mixed | Locked to their backend. |

(Figures from web research; bundle sizes and maintenance status not re-verified.)

## Best practices adopted
- One `<input inputmode="numeric" autocomplete="one-time-code">`; split boxes are an accessibility anti-pattern (fragmented reading, broken paste/autofill).
- WebOTP (`navigator.credentials.get({otp:{transport:["sms"]}})`) works in Chromium on Android only; the SMS must end with `@your.domain #123456`. Twilio Verify supports this via an app-hash / custom template. Elsewhere `autocomplete="one-time-code"` does the job (iOS/macOS Safari).

## Twilio Verify facts relevant to abuse and cost (verify before launch)
- Fraud Guard: automatic SMS pumping protection in Verify, on by default for SMS.
- Geo Permissions: allow only the countries you serve.
- Service Rate Limits API (`/v2/Services/{Sid}/RateLimits` + Buckets) for limits enforced by Twilio itself, keyed by values you pass (IP, phone).
- Price: about US$0.05 per successful verification plus per-channel delivery fees that vary by country. Check the current pricing page.
- WhatsApp: needs a WhatsApp sender tied to a WhatsApp Business Account (uncertain whether Twilio's shared sender is still offered).
- Email: needs a SendGrid integration (API key, authenticated domain, dynamic template with `{{twilio_code}}`).

## Sources
- https://www.twilio.com/docs/verify
- https://www.twilio.com/docs/verify/preventing-fraud/fraud-guard
- https://www.twilio.com/docs/verify/api/service-rate-limits
- https://github.com/guilhermerodz/input-otp
- https://github.com/jackocnr/intl-tel-input
- https://github.com/catamphetamine/libphonenumber-js
- https://webawesome.com/
- https://ionicframework.com/docs/api/input-otp
- https://developer.mozilla.org/en-US/docs/Web/API/OTPCredential
- https://wicg.github.io/web-otp/
