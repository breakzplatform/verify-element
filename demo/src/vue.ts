import { VerifyElement } from "@verify-element/vue";
import { createApp, h } from "vue";
import { createDemoTransport, setupDemoPage } from "./shared.js";

createApp({
  render: () => h(VerifyElement, { channels: "sms whatsapp email", lang: "pt-BR", transport: createDemoTransport() })
}).mount("#app");
setupDemoPage();
