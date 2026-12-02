# @verify-element/server

Small Twilio Verify helper with no Twilio SDK dependency.

```ts
import { createVerifyElement, createVerifyHandler } from "@verify-element/server";

const provider = createVerifyElement(
  { accountSid: "AC...", authToken: "secret" },
  { serviceSid: "VA..." }
);

export const handler = createVerifyHandler({ provider, channels: ["sms"] });
```

The main entry uses only the fetch API. Use `@verify-element/server/node` for the `node:http` adapter.
