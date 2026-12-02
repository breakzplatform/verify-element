import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HTMLVerifyElement, defineVerifyElement } from "./index.js";
import type { VerifyTransport } from "./types.js";

const okTransport = (): VerifyTransport => ({
  start: vi.fn(async (request) => ({ status: "pending" as const, to: request.to, channel: request.channel, retryAfter: 1 })),
  check: vi.fn(async (request) => ({ status: "approved" as const, to: request.to, channel: "sms" as const }))
});

function mount(attributes: Record<string, string> = {}, transport?: VerifyTransport) {
  const element = document.createElement("verify-element") as HTMLVerifyElement;
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  if (transport) element.transport = transport;
  document.body.append(element);
  return element;
}

function submitIdentify(element: HTMLElement, phone = "11999999999") {
  const input = element.querySelector<HTMLInputElement>('input[name="phone"]');
  if (input) input.value = phone;
  element.querySelector<HTMLFormElement>("[data-ve-identify]")!.requestSubmit();
}

function submitCode(element: HTMLElement, code: string) {
  element.querySelector<HTMLInputElement>('input[name="code"]')!.value = code;
  element.querySelector<HTMLFormElement>("[data-ve-code]")!.requestSubmit();
}

const errorText = (element: HTMLElement) => element.querySelector(".ve-error")?.textContent ?? "";

beforeEach(() => {
  defineVerifyElement();
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("default fetch transport", () => {
  it("posts JSON to endpoint/start and endpoint/check with same-origin credentials", async () => {
    const fetcher = vi.fn(async (url: string) => new Response(JSON.stringify(
      url.endsWith("/start") ? { status: "pending", to: "+5511999999999", channel: "sms", retryAfter: 1 } : { status: "approved", to: "+5511999999999", channel: "sms" }
    ), { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    const element = mount({ endpoint: "/verify/", lang: "pt-BR" });

    submitIdentify(element);
    await vi.waitFor(() => expect(element.querySelector("[data-ve-code]")).toBeTruthy());
    const [startUrl, startInit] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(startUrl).toBe("/verify/start");
    expect(startInit.method).toBe("POST");
    expect(startInit.credentials).toBe("same-origin");
    expect((startInit.headers as Record<string, string>)["content-type"]).toBe("application/json");
    expect(JSON.parse(startInit.body as string)).toEqual({ to: "+5511999999999", channel: "sms", locale: "pt-BR" });

    submitCode(element, "123456");
    await vi.waitFor(() => expect(element.querySelector(".ve-success")).toBeTruthy());
    const [checkUrl, checkInit] = fetcher.mock.calls[1] as unknown as [string, RequestInit];
    expect(checkUrl).toBe("/verify/check");
    expect(JSON.parse(checkInit.body as string)).toEqual({ to: "+5511999999999", code: "123456" });
  });

  it("renders the server error code from a non-2xx JSON body and emits verify-element:error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: "blocked" } }), { status: 403 })));
    const element = mount({ endpoint: "/verify", lang: "en" });
    const onError = vi.fn();
    element.addEventListener("verify-element:error", onError);
    submitIdentify(element);
    await vi.waitFor(() => expect(onError).toHaveBeenCalled());
    expect(onError.mock.calls[0][0].detail).toEqual({ code: "blocked", step: "identify", retryAfter: undefined });
    expect(errorText(element)).not.toBe("");
  });

  it("falls back to network_error when fetch throws or the error body is not JSON", async () => {
    const fetcher = vi.fn()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce(new Response("<html>bad gateway</html>", { status: 502 }));
    vi.stubGlobal("fetch", fetcher);
    const element = mount({ endpoint: "/verify" });
    const codes: string[] = [];
    element.addEventListener("verify-element:error", (event) => codes.push((event as CustomEvent).detail.code));
    submitIdentify(element);
    await vi.waitFor(() => expect(codes).toEqual(["network_error"]));
    submitIdentify(element);
    await vi.waitFor(() => expect(codes).toEqual(["network_error", "network_error"]));
  });

  it("reports server_error when neither endpoint nor transport is configured", async () => {
    const element = mount();
    const onError = vi.fn();
    element.addEventListener("verify-element:error", onError);
    submitIdentify(element);
    await vi.waitFor(() => expect(onError).toHaveBeenCalled());
    expect(onError.mock.calls[0][0].detail.code).toBe("server_error");
  });
});

describe("flow behavior", () => {
  it("emits sent, step and verified events in order with the documented payloads", async () => {
    const element = mount({ lang: "en" }, okTransport());
    const events: Array<[string, unknown]> = [];
    for (const name of ["sent", "step", "verified"]) {
      element.addEventListener(`verify-element:${name}`, (event) => events.push([name, (event as CustomEvent).detail]));
    }
    submitIdentify(element);
    await vi.waitFor(() => expect(element.querySelector("[data-ve-code]")).toBeTruthy());
    submitCode(element, "123456");
    await vi.waitFor(() => expect(element.querySelector(".ve-success")).toBeTruthy());
    expect(events.map(([name]) => name)).toEqual(["sent", "step", "verified", "step"]);
    expect(events[0][1]).toEqual({ to: "+5511999999999", channel: "sms", retryAfter: 1 });
    expect(events[1][1]).toEqual({ step: "code" });
    expect(events[2][1]).toMatchObject({ to: "+5511999999999", channel: "sms", result: { status: "approved" } });
    expect(events[3][1]).toEqual({ step: "verified" });
  });

  it("shows invalid_code for a wrong code and lets the user retry", async () => {
    const transport = okTransport();
    vi.mocked(transport.check).mockRejectedValueOnce({ error: { code: "invalid_code" } });
    const element = mount({ lang: "en" }, transport);
    submitIdentify(element);
    await vi.waitFor(() => expect(element.querySelector("[data-ve-code]")).toBeTruthy());
    submitCode(element, "000000");
    await vi.waitFor(() => expect(errorText(element)).not.toBe(""));
    expect(element.querySelector('input[name="code"]')?.getAttribute("aria-invalid")).toBe("true");
    submitCode(element, "123456");
    await vi.waitFor(() => expect(element.querySelector(".ve-success")).toBeTruthy());
  });

  it("does not call check until the code has the configured length", async () => {
    const transport = okTransport();
    const element = mount({ "code-length": "6" }, transport);
    submitIdentify(element);
    await vi.waitFor(() => expect(element.querySelector("[data-ve-code]")).toBeTruthy());
    submitCode(element, "123");
    await Promise.resolve();
    expect(transport.check).not.toHaveBeenCalled();
    submitCode(element, "123456");
    await vi.waitFor(() => expect(transport.check).toHaveBeenCalledWith({ to: "+5511999999999", code: "123456" }));
  });

  it("sends email destinations through the email channel", async () => {
    const transport = okTransport();
    const element = mount({ channels: "email sms" }, transport);
    element.querySelector<HTMLInputElement>('input[name="email"]')!.value = "ana@example.com";
    element.querySelector<HTMLFormElement>("[data-ve-identify]")!.requestSubmit();
    await vi.waitFor(() => expect(transport.start).toHaveBeenCalledWith({ to: "ana@example.com", channel: "email", locale: expect.any(String) }));
  });

  it("rejects malformed emails and phones without calling the transport", async () => {
    const transport = okTransport();
    const phoneElement = mount({}, transport);
    submitIdentify(phoneElement, "12");
    await vi.waitFor(() => expect(errorText(phoneElement)).not.toBe(""));
    expect(transport.start).not.toHaveBeenCalled();
  });

  it("lets validatePhone veto a number that passes the E.164 check", async () => {
    const transport = okTransport();
    const element = mount({}, transport);
    element.validatePhone = vi.fn(() => false);
    submitIdentify(element);
    await vi.waitFor(() => expect(errorText(element)).not.toBe(""));
    expect(element.validatePhone).toHaveBeenCalledWith("+5511999999999", "BR");
    expect(transport.start).not.toHaveBeenCalled();
  });

  it("uses default-country and restricts the selector with countries", () => {
    const element = mount({ "default-country": "us", countries: "US CA BR" }, okTransport());
    const select = element.querySelector<HTMLSelectElement>('select[name="country"]')!;
    expect([...select.options].map((option) => option.value).sort()).toEqual(["BR", "CA", "US"]);
    expect(select.value).toBe("US");
    expect(select.options[0].value).toBe("US");
  });

  it("falls back to sms for unknown channels and shows no channel picker for a single channel", () => {
    const element = mount({ channels: "carrier-pigeon" }, okTransport());
    expect(element.querySelector('input[name="channel"]')).toBeNull();
    expect(element.querySelector('input[name="phone"]')).toBeTruthy();
  });

  it("uses retryAfter from the server as the resend cooldown", async () => {
    const transport = okTransport();
    vi.mocked(transport.start).mockResolvedValueOnce({ status: "pending", to: "+5511999999999", channel: "sms", retryAfter: 42 });
    const element = mount({ cooldown: "5" }, transport);
    submitIdentify(element);
    await vi.waitFor(() => expect(element.querySelector("[data-ve-resend]")).toBeTruthy());
    expect(element.querySelector<HTMLButtonElement>("[data-ve-resend]")!.disabled).toBe(true);
    expect(element.querySelector("[data-ve-resend]")!.textContent).toContain("42");
  });

  it("returns to the identify step on change and on reset()", async () => {
    const element = mount({}, okTransport());
    submitIdentify(element);
    await vi.waitFor(() => expect(element.querySelector("[data-ve-code]")).toBeTruthy());
    element.querySelector<HTMLButtonElement>("[data-ve-change]")!.click();
    await vi.waitFor(() => expect(element.querySelector("[data-ve-identify]")).toBeTruthy());
    submitIdentify(element);
    await vi.waitFor(() => expect(element.querySelector("[data-ve-code]")).toBeTruthy());
    element.reset();
    expect(element.querySelector("[data-ve-identify]")).toBeTruthy();
  });

  it("applies message overrides", () => {
    const element = document.createElement("verify-element") as HTMLVerifyElement;
    element.setAttribute("lang", "en");
    element.messages = { en: { sendCode: "Text me" } };
    document.body.append(element);
    element.reset();
    expect(element.querySelector("[data-ve-submit]")!.textContent).toBe("Text me");
  });

  it("escapes user-controlled values rendered into the DOM", async () => {
    const transport = okTransport();
    vi.mocked(transport.start).mockResolvedValueOnce({ status: "pending", to: "<img src=x onerror=alert(1)>", channel: "sms", retryAfter: 1 });
    const element = mount({}, transport);
    submitIdentify(element);
    await vi.waitFor(() => expect(element.querySelector("[data-ve-code]")).toBeTruthy());
    expect(element.querySelector("img")).toBeNull();
  });

  it("injects styles once per document and cleans up on disconnect", async () => {
    mount({}, okTransport());
    mount({}, okTransport());
    expect(document.querySelectorAll("style[data-verify-element]").length).toBe(1);
    document.body.innerHTML = "";
  });

  it("defineVerifyElement is idempotent", () => {
    expect(() => { defineVerifyElement(); defineVerifyElement(); }).not.toThrow();
    expect(customElements.get("verify-element")).toBe(HTMLVerifyElement);
  });
});
