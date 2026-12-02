import VerifyElement from "@verify-element/svelte/VerifyElement.svelte";
import { mount } from "svelte";
import { createDemoTransport, setupDemoPage } from "./shared.js";

mount(VerifyElement, {
  target: document.getElementById("app")!,
  props: { channels: "sms whatsapp email", lang: "pt-BR", transport: createDemoTransport() }
});
setupDemoPage();
