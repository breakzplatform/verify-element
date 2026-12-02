#!/usr/bin/env node
// Manual end-to-end check against the real Twilio Verify API.
// Usage: TWILIO_ACCOUNT_SID=... TWILIO_AUTH_TOKEN=... TWILIO_VERIFY_SERVICE_SID=... \
//        node scripts/smoke-real.mjs +5511999999999 [sms|whatsapp|email]
// Credentials are read from the environment only. Run `npm run build` first.
import { createInterface } from "node:readline/promises";
import { createVerifyElement, createVerifyHandler } from "../packages/server/dist/index.js";

const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_API_KEY, TWILIO_API_SECRET, TWILIO_VERIFY_SERVICE_SID } = process.env;
const [to, channel = "sms"] = process.argv.slice(2);

if (!to || !TWILIO_ACCOUNT_SID || !TWILIO_VERIFY_SERVICE_SID || !(TWILIO_AUTH_TOKEN || (TWILIO_API_KEY && TWILIO_API_SECRET))) {
  console.error("Missing destination or TWILIO_* variables. See the header of this file.");
  process.exit(2);
}

const provider = createVerifyElement(
  TWILIO_AUTH_TOKEN
    ? { accountSid: TWILIO_ACCOUNT_SID, authToken: TWILIO_AUTH_TOKEN }
    : { accountSid: TWILIO_ACCOUNT_SID, apiKeySid: TWILIO_API_KEY, apiKeySecret: TWILIO_API_SECRET },
  { serviceSid: TWILIO_VERIFY_SERVICE_SID }
);
const handler = createVerifyHandler({ provider, channels: ["sms", "whatsapp", "email"], rateLimit: false, onError: (error) => console.error("onError:", error) });

async function call(action, body) {
  const response = await handler(new Request(`http://local/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  const json = await response.json();
  console.log(`${action} -> ${response.status}`, JSON.stringify(json));
  return { status: response.status, json };
}

const readline = createInterface({ input: process.stdin, output: process.stdout });
const started = await call("start", { to, channel, locale: "en" });
if (started.status !== 200) process.exit(1);

const wrong = await call("check", { to, code: "000000" });
console.log(wrong.json.error?.code === "invalid_code" ? "OK  wrong code -> invalid_code" : "CHECK wrong code did not map to invalid_code (compare with docs/real-credentials-checklist.md)");

const code = (await readline.question("Code you received: ")).trim();
const approved = await call("check", { to, code });
readline.close();
process.exit(approved.status === 200 && approved.json.status === "approved" ? 0 : 1);
