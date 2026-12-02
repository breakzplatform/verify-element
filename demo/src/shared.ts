import { createMockVerify, createVerifyHandler } from "@verify-element/server";
import type { VerifyTransport } from "@verify-element/core";

export function setupDemoPage(root: ParentNode = document) {
  const langToggle = root.querySelector<HTMLButtonElement>("[data-lang]");
  const themeToggle = root.querySelector<HTMLButtonElement>("[data-theme-toggle]");
  const output = root.querySelector<HTMLPreElement>("[data-output]");
  const elements = () => Array.from(root.querySelectorAll("verify-element"));

  langToggle?.addEventListener("click", () => {
    const next = langToggle.dataset.lang === "pt-BR" ? "en" : "pt-BR";
    langToggle.dataset.lang = next;
    langToggle.textContent = next;
    elements().forEach((element) => element.setAttribute("lang", next));
  });

  const themes = ["light", "dark", "terminal"];
  themeToggle?.addEventListener("click", () => {
    const current = document.documentElement.dataset.theme ?? "light";
    const next = themes[(themes.indexOf(current) + 1) % themes.length];
    document.documentElement.dataset.theme = next;
    themeToggle.textContent = next;
  });

  root.addEventListener("verify-element:verified", (event) => {
    if (output) output.textContent = JSON.stringify((event as CustomEvent).detail, null, 2);
  });
}

export function createDemoTransport(): VerifyTransport {
  const handler = createVerifyHandler({
    provider: createMockVerify({ code: "123456", retryAfter: 15 }),
    channels: ["sms", "whatsapp", "email"],
    rateLimit: {
      startDestinationLimit: 2,
      startDestinationIntervalMs: 0,
      startDestinationWindowMs: 60_000
    },
    onVerified: async () => ({ demoToken: "mock-token" })
  });
  return {
    async start(request) {
      return post(handler, "/start", request);
    },
    async check(request) {
      return post(handler, "/check", request);
    }
  };
}

async function post(handler: (request: Request) => Promise<Response>, path: string, body: unknown) {
  const response = await handler(new Request(`https://demo.local${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  }));
  const json = await response.json();
  if (!response.ok) throw json;
  return json;
}
