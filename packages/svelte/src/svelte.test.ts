import { describe, expect, it, vi } from "vitest";
import { defineVerifyElement, type StartRequest, type HTMLVerifyElement } from "@verify-element/core";
import { mount, unmount } from "svelte";
import VerifyElement from "./VerifyElement.svelte";
import { verifyElement } from "./index.js";

describe("Svelte action", () => {
  it("passes options and receives events", async () => {
    defineVerifyElement();
    const element = document.createElement("verify-element") as HTMLVerifyElement;
    document.body.append(element);
    const onsent = vi.fn();
    verifyElement(element, {
      channels: "sms email",
      onsent,
      transport: {
        start: vi.fn(async (request: StartRequest) => ({ status: "pending" as const, to: request.to, channel: request.channel, retryAfter: 1 })),
        check: vi.fn()
      }
    });
    element.querySelector<HTMLInputElement>('input[name="phone"]')!.value = "11999999999";
    element.querySelector<HTMLFormElement>("form")!.requestSubmit();
    await vi.waitFor(() => expect(onsent).toHaveBeenCalledWith(expect.objectContaining({ to: "+5511999999999" })));
  });
});

describe("Svelte component", () => {
  it("renders the custom element and passes props", async () => {
    const onsent = vi.fn();
    const component = mount(VerifyElement, {
      target: document.body,
      props: {
        channels: "sms email",
        onsent,
        transport: {
          start: vi.fn(async (request: StartRequest) => ({ status: "pending" as const, to: request.to, channel: request.channel, retryAfter: 1 })),
          check: vi.fn()
        }
      }
    });
    const element = document.querySelector("verify-element") as HTMLVerifyElement;
    await vi.waitFor(() => expect(element.querySelector('input[name="phone"]')).toBeTruthy());
    element.querySelector<HTMLInputElement>('input[name="phone"]')!.value = "11999999999";
    element.querySelector<HTMLFormElement>("form")!.requestSubmit();
    await vi.waitFor(() => expect(onsent).toHaveBeenCalledWith(expect.objectContaining({ to: "+5511999999999" })));
    unmount(component);
  });
});
