# verify-element/go

Go core of verify-element (package `twilioverify`): verification backed by [Twilio Verify](https://www.twilio.com/docs/verify).

- One-time codes over SMS or WhatsApp: `Service.Start` and `Service.Check`.
- Authenticator-app (TOTP) factors managed by Twilio: `EnrollTOTP`, `ConfirmTOTP`, `CheckTOTP`, `DeleteTOTP`. Twilio only receives a SHA-256 digest of the user identity (`IdentityFor`), never the raw ID.
- A server-to-server HTTP API with Bearer authentication: `NewHandler`, or `RegisterRoutes` plus `RequireBearer` to serve extra routes next to it.

This API is not the browser wire protocol of `<verify-element>` (`/start` and `/check` without a Bearer token, rate limited per IP and destination). Use `@verify-element/server` for the component.

## Usage

```go
config, err := twilioverify.ConfigFromEnv()
if err != nil {
	log.Fatal(err)
}
service, err := twilioverify.New(config)
if err != nil {
	log.Fatal(err)
}
_, err = service.Start(ctx, twilioverify.StartRequest{Method: twilioverify.MethodSMS, Destination: "+5511999994321"})
```

Environment: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` (or `TWILIO_API_KEY` with `TWILIO_API_SECRET`), `TWILIO_VERIFY_SERVICE_SID`, `TWILIO_VERIFY_METHODS` (comma separated, default `totp,whatsapp`). `ConfigFromLookup` takes a custom variable source.

## HTTP API

All routes except `GET /healthz` need `Authorization: Bearer <token>`; an empty token rejects every request.

| Method | Path | Body |
|---|---|---|
| `GET` | `/healthz` | |
| `POST` | `/v1/start` | `{"method":"sms"\|"whatsapp","destination":"+E164"}` |
| `POST` | `/v1/check` | `{"destination","code"}` |
| `POST` | `/v1/totp/enroll` | `{"identity","issuer","account_name"}` |
| `POST` | `/v1/totp/confirm` | `{"state","code"}` |
| `POST` | `/v1/totp/check` | `{"state","code"}` |
| `DELETE` | `/v1/totp` | `{"state"}` or `{"identity","factor_sid"}` |

Errors are `{"error","code","message"}` with codes `invalid_code`, `invalid_destination`, `unsupported_method`, `invalid_state`, `max_attempts`, `bad_request`, `payload_too_large`, `unauthorized`, `internal`.

## Tests

```sh
go test ./...
```
