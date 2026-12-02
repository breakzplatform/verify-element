import { afterEach } from "vitest";

afterEach(() => {
  document.body.innerHTML = "";
  document.head.querySelectorAll("[data-verify-element]").forEach((node) => node.remove());
});
