# Real-credentials checklist

Run this once with a Twilio account before launch. Credentials stay in your shell environment and never enter the repo.

## Setup

- [ ] Twilio account (trial is fine) with a Verify Service. Note the Service SID (`VA...`).
- [ ] Trial accounts can only text verified numbers: add your phone under Verified Caller IDs.
- [ ] Optional: WhatsApp sender (WABA) and a SendGrid integration for email.
- [ ] `export TWILIO_ACCOUNT_SID=AC... TWILIO_AUTH_TOKEN=... TWILIO_VERIFY_SERVICE_SID=VA...` (or `TWILIO_API_KEY` + `TWILIO_API_SECRET` instead of the token).
- [ ] `npm ci && npm run build`

## Server path

```sh
node scripts/smoke-real.mjs +5511999999999 sms
```

Expected: `start -> 200`, wrong code `-> 400 invalid_code`, then the real code `-> 200 approved`.

- [x] SMS start and approve (2026-11-22)
- [ ] WhatsApp (`... whatsapp`) if a sender is configured
- [ ] Email (`you@example.com email`) if SendGrid is configured

## Error mapping (checked against the live API on 2026-11-22)

The mapping lives in `twilioError()` in `packages/server/src/index.ts`. Check each against Twilio's actual response and fix the table if it differs:

| Trigger | Expected code | Observed |
|---|---|---|
| Malformed number such as `+55119876` | `invalid_phone` (Twilio 60200) | 400 / 60200 -> `invalid_phone` |
| Wrong code | `invalid_code` | 200 with `status: pending` -> `invalid_code` |
| 6th wrong check (5 allowed) | `max_attempts` (60202) | 429 / 60202 -> `max_attempts`; the right code is refused afterwards too |
| New start right after the lockout | `rate_limited` (60203) | 429 / 60203 -> `rate_limited` |
| Check with no pending verification (expired or already approved) | `expired` | 404 / 20404 -> `expired` |
| Wrong Service SID | `server_error` | 404 / 20404 on `Verifications` -> `server_error` (was `expired` before the fix) |
| Bad credentials | `server_error` | 401 / 20003 -> `server_error` |
| Email without a SendGrid mailer | `channel_unavailable` | 400 / 60217 -> `channel_unavailable` (was `server_error` before the fix) |
| WhatsApp without your own sender | | 201, silently sent as SMS (Twilio default since March 2025) |
| Country that needs vetting (China) | `channel_unavailable` (60220) | 400 / 60220 |
| Country blocked by Geo Permissions | `blocked` (60410 / 60605) | Not observed: the default Verify Geo Permissions allowed every country tried. Do not test this with real numbers; read the console settings instead. |

## Browser path

- [x] Serve the demo or your own page with `<verify-element endpoint="/verify">` behind `createVerifyHandler` and run the flow on a phone.
- [ ] iOS Safari and Android Chrome: the one-time-code suggestion appears on the code input.
- [ ] Android Chrome: WebOTP fills the code (SMS must end with `@your-origin #code`; Twilio's default template does not, so this likely needs a custom template).
- [ ] pt-BR copy reads correctly.

## Go core

There is no CLI in `go/`. Write a throwaway `main` that calls `ConfigFromEnv()`, `twilioverify.New(config)`, then `Start` and `Check` (see `go/README.md`).

- [x] `Service.Start` and `Service.Check` against the real service (2026-11-22).
- [x] `EnrollTOTP` / `ConfirmTOTP` / `CheckTOTP`, then `DeleteTOTP` (2026-11-22, codes generated from the enrolled secret).

Desktop Chrome against the Cloudflare Worker example under `wrangler dev` passed on 2026-11-22: wrong code shows the error, the real code fires `verify-element:verified`. Phones (iOS Safari, Android Chrome) are still open.

Record results in an issue or your launch notes.
