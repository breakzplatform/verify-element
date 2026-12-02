# verify-element

A small, framework-agnostic `<verify-element>` web component for phone and email verification on top of [Twilio Verify](https://www.twilio.com/docs/verify).

The browser never sees Twilio credentials. The component talks to your own server over two JSON endpoints (`/start` and `/check`), and the server package bridges to Twilio.

> Independent project, not affiliated with or endorsed by Twilio.

**Status:** pre-release. The packages are not published to npm yet; until they are, use them from this repository (see [Development](#development)).

## Packages

| Package | What it is |
|---|---|
| `@verify-element/core` | The `<verify-element>` custom element. No runtime dependencies. |
| `@verify-element/server` | Fetch/WinterCG handler for Twilio Verify, with a mock provider and rate limiting. |
| `@verify-element/react`, `/vue`, `/svelte` | Thin wrappers with no logic of their own. |
| `go/` | Go core (`twilioverify`): Verify, TOTP and a server-to-server HTTP API. See [`go/README.md`](go/README.md). |
| `demo/` | Static demo pages (Vanilla, React, Vue, Svelte) with Twilio mocked in the browser. |

## Install

```sh
npm install @verify-element/core        # the element
npm install @verify-element/server      # your backend
npm install @verify-element/react       # optional: or /vue, /svelte
```

## Usage

Register the element once, then use the tag anywhere:

```ts
import { defineVerifyElement } from "@verify-element/core";

defineVerifyElement(); // idempotent; pass a tag name to override "verify-element"
```

Or import the side-effect entry: `import "@verify-element/core/define";`.

```html
<verify-element endpoint="/verify" channels="sms whatsapp email" default-country="US"></verify-element>

<script type="module">
  const element = document.querySelector("verify-element");
  element.addEventListener("verify-element:verified", (event) => {
    console.log(event.detail.to, event.detail.result);
  });
</script>
```

### Attributes

| Attribute | Default | Meaning |
|---|---|---|
| `endpoint` | none | Base URL of your server; the element POSTs to `${endpoint}/start` and `${endpoint}/check` (same-origin credentials). |
| `lang` | closest `[lang]` ancestor, then `navigator.language` | `en` or `pt-BR`. Any `pt*` maps to `pt-BR`; everything else to `en`. |
| `channels` | `sms` | Space-separated subset of `sms whatsapp email`. Order is the UI order and the first one is selected; one channel hides the picker. |
| `default-country` | `BR` | ISO 3166 alpha-2 code preselected in the country list. |
| `countries` | all | Space-separated allowlist of ISO codes shown in the country list. |
| `hide-country` | off | Boolean. Hides the country list; numbers use `default-country` (a typed `+` or `00` code still switches it). |
| `code-length` | `6` | Expected code length, 4 to 10. |
| `cooldown` | `30` | Seconds before "resend" is enabled. The server's `retryAfter` takes priority. |

JS properties and methods:

- `transport`: object with `start(request)` and `check(request)`, used instead of `endpoint`. Handy for tests, demos, or hosts that do not use `fetch` directly.
- `messages`: per-locale text overrides, e.g. `{ en: { sendCode: "Text me" } }`.
- `phoneFormat`: `{ format(national, iso), placeholder?(iso) }`, how the number is formatted while typing and which example shows as the placeholder. The built-in one formats Brazil, the US and Canada, and groups other countries' digits by three. For every country, use the optional libphonenumber build (install `libphonenumber-js`):

  ```js
  import { libphonenumberFormat } from "@verify-element/core/libphonenumber";
  document.querySelector("verify-element").phoneFormat = libphonenumberFormat();
  ```

  Or pass your own object.
- `validatePhone(e164, iso)`: return `false` to reject a number. Client validation is intentionally loose (8 to 15 digits); plug in libphonenumber here for strict checks.
- `value`: the current E.164 number or email (read-only).
- `reset()` and `focus()`.

### Events

All events bubble and are composed `CustomEvent`s.

| Event | `detail` |
|---|---|
| `verify-element:step` | `{ step: "identify" \| "code" \| "verified" }` |
| `verify-element:sent` | `{ to, channel, retryAfter }` |
| `verify-element:verified` | `{ to, channel, result }`, where `result` is the full server JSON (including anything you add in `onVerified`) |
| `verify-element:error` | `{ code, step, retryAfter? }` |

### Frameworks

React:

```tsx
import { VerifyElement } from "@verify-element/react";

<VerifyElement endpoint="/verify" channels="sms whatsapp email" onVerified={(detail) => console.log(detail)} />;
```

Vue 3 (tell the compiler about the custom element if you use the tag directly: `compilerOptions.isCustomElement`):

```ts
import { VerifyElement } from "@verify-element/vue";
```

```vue
<VerifyElement endpoint="/verify" channels="sms whatsapp email" @verified="onVerified" />
```

Svelte 5:

```svelte
<script>
  import VerifyElement from "@verify-element/svelte/VerifyElement.svelte";
</script>

<VerifyElement endpoint="/verify" channels="sms whatsapp email" onverified={(detail) => console.log(detail)} />
```

## Server

```ts
import { createServer } from "node:http";
import { createVerifyElement, createVerifyHandler } from "@verify-element/server";
import { toNodeListener } from "@verify-element/server/node";

const provider = createVerifyElement(
  { accountSid: process.env.TWILIO_ACCOUNT_SID!, authToken: process.env.TWILIO_AUTH_TOKEN! },
  { serviceSid: process.env.TWILIO_VERIFY_SERVICE_SID! }
);

const handler = createVerifyHandler({
  provider,
  channels: ["sms", "whatsapp", "email"],
  allowedCountries: ["+55", "+1"],
  trustProxy: true,
  onVerified: async ({ to }) => ({ verifiedTo: to }) // merged into the /check response
});

createServer(toNodeListener(handler)).listen(3000);
```

The main entry is runtime-agnostic (Fetch `Request` in, `Response` out, no `node:` imports), so the handler also runs on Bun, Deno, Cloudflare Workers, Hono or Next route handlers. Twilio is called with plain `fetch`; there is no SDK dependency. You can authenticate with an API key instead of the auth token: `{ accountSid, apiKeySid, apiKeySecret }`.

Channels need setup on the Twilio side. SMS works on any Verify Service. WhatsApp needs your own WhatsApp sender (Meta has required one since March 2024); without it, Twilio silently sends the code by SMS (the default since March 2025), and the `/check` response reports `channel: "sms"`. Email needs a SendGrid integration (a "Mailer") on the Service; without it `/start` returns `channel_unavailable`.

`createVerifyHandler` options: `provider`, `channels`, `allowedCountries`, `rateLimit` (or `false`), `store`, `getClientIp`, `trustProxy`, `onVerified`, `onError`, `basePath`.

For local development and tests use `createMockVerify()` instead of `createVerifyElement()`: code `123456` is approved, `000000` is invalid, `111111` is expired, numbers ending in `0000` are blocked, and a third `/start` for one number within 60 seconds is rate limited.

## Styling

The element ships unstyled. It renders in the light DOM (so autofill for `tel` and `one-time-code` works on iOS and Android) as plain markup with `ve-*` classes (`ve-card`, `ve-form`, `ve-field`, `ve-label`, `ve-input`, `ve-select`, `ve-row`, `ve-segments`, `ve-button`, `ve-button-primary`, `ve-error`, `ve-muted`, `ve-success`, `ve-code`), so your own CSS styles it like any other form. Each field is a block with its label first, so with no CSS at all it still reads as an ordinary form in the browser's default style. The demo site has two example stylesheets in [`demo/src/looks/`](demo/src/looks/): `ds.css` (the author's design system) and `twilio.css` (a minimal look inspired by Twilio's open-source Paste design system).

## Wire protocol

```
POST /start  { "to": "+5511999999999" | "a@b.co", "channel": "sms", "locale": "en" }
  200 { "status": "pending", "to": "...", "channel": "sms", "retryAfter": 30 }

POST /check  { "to": "...", "code": "123456" }
  200 { "status": "approved", "to": "...", "channel": "sms", ...extra }

errors: 4xx/5xx { "error": { "code": "<ErrorCode>", "retryAfter": 30 } }
```

`ErrorCode` is one of `invalid_phone`, `invalid_email`, `invalid_code`, `expired`, `max_attempts`, `rate_limited`, `channel_unavailable`, `blocked`, `server_error`, `network_error`. `network_error` is client-side only (the request itself failed). Request bodies are limited to 2 KB.

## Accessibility

Real `<form>` elements, visible labels, a persistent live region that announces step changes in the current language, managed focus (including moving focus to an invalid field), `aria-invalid` with `aria-describedby`, and a single input with `autocomplete="one-time-code"`. WebOTP is used where the browser supports it.

## Abuse and toll fraud

SMS pumping is automated abuse that generates traffic to premium destinations the attacker controls. Use Twilio's Verify Fraud Guard and Geo Permissions, restrict countries with `allowedCountries`, and keep the built-in per-IP and per-destination rate limits. The default limiter is in memory; with several instances, plug in Redis or similar through the `RateLimitStore` interface (`hit(key, windowMs) => { count, resetMs }`). Behind a proxy, set `trustProxy` or `getClientIp`, otherwise per-IP limits are skipped.

## Go core

The module in `go/` (`github.com/breakzplatform/verify-element/go`, package `twilioverify`) is the Twilio Verify core for non-JS backends: SMS/WhatsApp `Start`/`Check`, managed TOTP factors, `ConfigFromEnv`, and a Bearer-protected server-to-server HTTP API (`NewHandler`). It is not the browser wire protocol above: a Go handler for `<verify-element>` is still missing. Details in [`go/README.md`](go/README.md).

## Development

```sh
npm ci
npm run build      # packages, then demo
npm run typecheck
npm test           # vitest: core, server, React, Vue, Svelte
(cd go && go test ./...)
```

Testing against the real Twilio API is a manual step, see [`docs/real-credentials-checklist.md`](docs/real-credentials-checklist.md) and `scripts/smoke-real.mjs`.

## Roadmap

Angular and Solid wrappers are the next candidates.

## License

Apache-2.0, see [`LICENSE`](LICENSE).
