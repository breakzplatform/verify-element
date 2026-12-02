import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import { VerifyElement } from "./index.js";

describe("Vue wrapper", () => {
  it("passes props and emits events", async () => {
    const transport = {
      start: vi.fn(async (request: { to: string; channel: "sms" }) => ({ status: "pending" as const, to: request.to, channel: request.channel, retryAfter: 1 })),
      check: vi.fn()
    };
    const wrapper = mount(VerifyElement, { props: { channels: "sms email", transport }, attachTo: document.body });
    await nextTick();
    const element = wrapper.element as HTMLElement;
    await vi.waitFor(() => expect(element.querySelector('input[name="phone"]')).toBeTruthy());
    (element.querySelector('input[name="phone"]') as HTMLInputElement).value = "11999999999";
    element.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(wrapper.emitted("sent")?.[0][0]).toMatchObject({ to: "+5511999999999" }));
  });
});
