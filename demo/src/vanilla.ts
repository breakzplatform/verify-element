import { defineVerifyElement, type HTMLVerifyElement } from "@verify-element/core";
import { createDemoTransport, setupDemoPage } from "./shared.js";

defineVerifyElement();
const element = document.querySelector<HTMLVerifyElement>("verify-element");
if (element) element.transport = createDemoTransport();
setupDemoPage();
