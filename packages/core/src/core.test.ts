import { beforeEach, describe, expect, it, vi } from "vitest";
import { HTMLVerifyElement, buildE164, defineVerifyElement, detectCountry, formatNational, isValidE164, messages, normalizeLocale } from "./index.js";
import type { VerifyTransport } from "./types.js";

describe("phone utilities", () => {
  it("builds E.164 values and strips trunk prefixes when appropriate", () => {
    expect(buildE164("(11) 99999-9999", "BR")).toBe("+5511999999999");
    expect(buildE164("020 7946 0958", "GB")).toBe("+442079460958");
    expect(buildE164("06 6982", "IT")).toBe("+39066982");
  });

  it("detects countries by longest dial code and formats light masks", () => {
    expect(detectCountry("+5511999999999")?.iso).toBe("BR");
    expect(detectCountry("00442079460958")?.iso).toBe("GB");
    expect(formatNational("11999999999", "BR")).toBe("(11) 99999-9999");
    expect(formatNational("4155550100", "US")).toBe("(415) 555-0100");
  });

  it("formats numbers as they are typed", () => {
    expect(formatNational("1", "BR")).toBe("(1");
    expect(formatNational("119", "BR")).toBe("(11) 9");
    expect(formatNational("1199999", "BR")).toBe("(11) 9999-9");
    expect(formatNational("1133334444", "BR")).toBe("(11) 3333-4444");
    expect(formatNational("415", "US")).toBe("(415");
    expect(formatNational("4155", "US")).toBe("(415) 5");
    expect(formatNational("2079460958", "GB")).toBe("207 946 095 8");
    expect(formatNational("", "BR")).toBe("");
  });

  it("validates E.164 bounds", () => {
    expect(isValidE164("+5511999999999")).toBe(true);
    expect(isValidE164("+123")).toBe(false);
    expect(isValidE164("5511999999999")).toBe(false);
  });
});

describe("i18n", () => {
  it("falls back to en unless locale starts with pt", () => {
    expect(normalizeLocale("pt-PT")).toBe("pt-BR");
    expect(normalizeLocale("fr")).toBe("en");
    expect(messages["pt-BR"].sendCode).toBe("Enviar código");
  });
});

describe("HTMLVerifyElement", () => {
  beforeEach(() => {
    defineVerifyElement();
  });

  it("runs identify to verified with fake transport", async () => {
    const transport: VerifyTransport = {
      start: vi.fn(async (request) => ({ status: "pending" as const, to: request.to, channel: request.channel, retryAfter: 1 })),
      check: vi.fn(async (request) => ({ status: "approved" as const, to: request.to, channel: "sms" as const, token: "abc" }))
    };
    const element = document.createElement("verify-element") as HTMLVerifyElement;
    element.transport = transport;
    element.setAttribute("cooldown", "1");
    document.body.append(element);

    element.querySelector<HTMLInputElement>('input[name="phone"]')!.value = "11999999999";
    element.querySelector<HTMLFormElement>("[data-ve-identify]")!.requestSubmit();
    await vi.waitFor(() => expect(element.querySelector("[data-ve-code]")).toBeTruthy());

    const verified = vi.fn();
    element.addEventListener("verify-element:verified", verified);
    element.querySelector<HTMLInputElement>('input[name="code"]')!.value = "123456";
    element.querySelector<HTMLFormElement>("[data-ve-code]")!.requestSubmit();
    await vi.waitFor(() => expect(element.querySelector(".ve-success")).toBeTruthy());
    expect(verified.mock.calls[0][0].detail.result.token).toBe("abc");
  });

  it("renders errors and aria-invalid", async () => {
    const element = document.createElement("verify-element") as HTMLVerifyElement;
    element.transport = { start: vi.fn(), check: vi.fn() };
    element.setAttribute("channels", "sms email");
    document.body.append(element);
    element.querySelector<HTMLInputElement>('input[name="phone"]')!.value = "12";
    element.querySelector<HTMLFormElement>("[data-ve-identify]")!.requestSubmit();
    await vi.waitFor(() => expect(element.querySelector('[role="alert"]')?.textContent).toContain("valid phone"));
    expect(element.querySelector<HTMLInputElement>('input[name="phone"]')?.getAttribute("aria-invalid")).toBe("true");
  });

  it("counts down resend and announces availability", async () => {
    vi.useFakeTimers();
    const element = document.createElement("verify-element") as HTMLVerifyElement;
    element.transport = {
      start: vi.fn(async (request) => ({ status: "pending" as const, to: request.to, channel: request.channel, retryAfter: 2 })),
      check: vi.fn()
    };
    document.body.append(element);
    element.querySelector<HTMLInputElement>('input[name="phone"]')!.value = "11999999999";
    element.querySelector<HTMLFormElement>("[data-ve-identify]")!.requestSubmit();
    await vi.waitFor(() => expect(element.querySelector("[data-ve-resend]")?.textContent).toContain("2"));
    await vi.advanceTimersByTimeAsync(2000);
    expect(element.querySelector("[data-ve-resend]")?.textContent).toBe("Resend");
    expect(element.textContent).toContain("resend the code now");
    vi.useRealTimers();
  });

  it("keeps code input value and focus while cooldown ticks", async () => {
    vi.useFakeTimers();
    const element = document.createElement("verify-element") as HTMLVerifyElement;
    element.transport = {
      start: vi.fn(async (request) => ({ status: "pending" as const, to: request.to, channel: request.channel, retryAfter: 2 })),
      check: vi.fn()
    };
    document.body.append(element);
    element.querySelector<HTMLInputElement>('input[name="phone"]')!.value = "11999999999";
    element.querySelector<HTMLFormElement>("[data-ve-identify]")!.requestSubmit();
    await vi.waitFor(() => expect(element.querySelector<HTMLInputElement>('input[name="code"]')).toBeTruthy());
    const codeInput = element.querySelector<HTMLInputElement>('input[name="code"]')!;
    codeInput.focus();
    codeInput.value = "12";
    codeInput.dispatchEvent(new Event("input", { bubbles: true }));
    const alertBefore = element.querySelector("[role='alert']");

    await vi.advanceTimersByTimeAsync(1000);

    expect(element.querySelector<HTMLInputElement>('input[name="code"]')!.value).toBe("12");
    expect(document.activeElement).toBe(codeInput);
    expect(element.querySelector("[role='alert']")).toBe(alertBefore);
    vi.useRealTimers();
  });

  it("stores code across re-render and guards double submission", async () => {
    const check = vi.fn(async (request) => ({ status: "approved" as const, to: request.to, channel: "sms" as const }));
    const element = document.createElement("verify-element") as HTMLVerifyElement;
    element.transport = {
      start: vi.fn(async (request) => ({ status: "pending" as const, to: request.to, channel: request.channel, retryAfter: 1 })),
      check
    };
    document.body.append(element);
    element.querySelector<HTMLInputElement>('input[name="phone"]')!.value = "11999999999";
    element.querySelector<HTMLFormElement>("[data-ve-identify]")!.requestSubmit();
    await vi.waitFor(() => expect(element.querySelector<HTMLInputElement>('input[name="code"]')).toBeTruthy());
    const input = element.querySelector<HTMLInputElement>('input[name="code"]')!;
    input.value = "123456";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    element.setAttribute("lang", "pt-BR");
    expect(element.querySelector<HTMLInputElement>('input[name="code"]')!.value).toBe("123456");
    element.querySelector<HTMLFormElement>("[data-ve-code]")!.requestSubmit();
    await vi.waitFor(() => expect(check).toHaveBeenCalledTimes(1));
  });

  it("keeps the live region node across renders and localizes announcements", async () => {
    const element = document.createElement("verify-element") as HTMLVerifyElement;
    element.transport = {
      start: vi.fn(async (request) => ({ status: "pending" as const, to: request.to, channel: request.channel, retryAfter: 1 })),
      check: vi.fn()
    };
    element.setAttribute("lang", "pt-BR");
    document.body.append(element);
    const liveRegion = element.querySelector("[data-ve-live]");
    element.querySelector<HTMLInputElement>('input[name="phone"]')!.value = "11999999999";
    element.querySelector<HTMLFormElement>("[data-ve-identify]")!.requestSubmit();
    await vi.waitFor(() => expect(element.querySelector("[data-ve-live]")?.textContent).toContain("Código enviado"));
    expect(element.querySelector("[data-ve-live]")).toBe(liveRegion);
  });

  it("reports resend failures as code-step errors", async () => {
    const errors = vi.fn();
    const element = document.createElement("verify-element") as HTMLVerifyElement;
    element.transport = {
      start: vi.fn()
        .mockResolvedValueOnce({ status: "pending", to: "+5511999999999", channel: "sms", retryAfter: 0 })
        .mockRejectedValueOnce({ error: { code: "rate_limited", retryAfter: 10 } }),
      check: vi.fn()
    };
    element.addEventListener("verify-element:error", errors);
    document.body.append(element);
    element.querySelector<HTMLInputElement>('input[name="phone"]')!.value = "11999999999";
    element.querySelector<HTMLFormElement>("[data-ve-identify]")!.requestSubmit();
    await vi.waitFor(() => expect(element.querySelector("[data-ve-resend]")).toBeTruthy());
    element.querySelector<HTMLButtonElement>("[data-ve-resend]")!.click();
    await vi.waitFor(() => expect(errors).toHaveBeenCalledWith(expect.objectContaining({ detail: expect.objectContaining({ step: "code" }) })));
  });

  it("uses localized country names and updates plus-number detection in place", () => {
    const element = document.createElement("verify-element") as HTMLVerifyElement;
    element.setAttribute("lang", "pt-BR");
    document.body.append(element);
    expect(element.querySelector("option")?.textContent).toContain("Brasil +55");
    const phoneInput = element.querySelector<HTMLInputElement>('input[name="phone"]')!;
    const countrySelect = element.querySelector<HTMLSelectElement>('select[name="country"]')!;
    phoneInput.focus();
    phoneInput.value = "+14155550100";
    phoneInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(countrySelect.value).toBe("US");
    expect(phoneInput.value).toBe("(415) 555-0100");
    expect(document.activeElement).toBe(phoneInput);
  });

  it("keeps state when language changes", async () => {
    const element = document.createElement("verify-element") as HTMLVerifyElement;
    element.transport = {
      start: vi.fn(async (request) => ({ status: "pending" as const, to: request.to, channel: request.channel, retryAfter: 1 })),
      check: vi.fn()
    };
    document.body.append(element);
    element.querySelector<HTMLInputElement>('input[name="phone"]')!.value = "11999999999";
    element.querySelector<HTMLFormElement>("[data-ve-identify]")!.requestSubmit();
    await vi.waitFor(() => expect(element.querySelector("[data-ve-code]")).toBeTruthy());
    element.querySelector<HTMLInputElement>('input[name="code"]')!.value = "42";
    element.querySelector<HTMLInputElement>('input[name="code"]')!.dispatchEvent(new Event("input", { bubbles: true }));
    element.setAttribute("lang", "pt-BR");
    expect(element.querySelector("[data-ve-code]")?.textContent).toContain("Enviamos");
    expect(element.querySelector<HTMLInputElement>('input[name="code"]')?.value).toBe("42");
  });

  it("sets aria-describedby and focuses invalid inputs", async () => {
    const element = document.createElement("verify-element") as HTMLVerifyElement;
    element.transport = { start: vi.fn(), check: vi.fn() };
    element.setAttribute("channels", "sms email");
    document.body.append(element);
    element.querySelector<HTMLInputElement>('input[name="phone"]')!.value = "12";
    element.querySelector<HTMLFormElement>("[data-ve-identify]")!.requestSubmit();
    await vi.waitFor(() => expect(document.activeElement).toBe(element.querySelector<HTMLInputElement>('input[name="phone"]')));
    const describedBy = element.querySelector<HTMLInputElement>('input[name="phone"]')?.getAttribute("aria-describedby");
    expect(element.querySelector(".ve-error")?.id).toBe(describedBy);

    element.querySelector<HTMLInputElement>('input[value="email"]')!.click();
    element.querySelector<HTMLInputElement>('input[name="email"]')!.value = "not-email";
    element.querySelector<HTMLFormElement>("[data-ve-identify]")!.requestSubmit();
    await vi.waitFor(() => expect(document.activeElement).toBe(element.querySelector<HTMLInputElement>('input[name="email"]')));
  });

  it("shows an example number, or a hint, as the placeholder", () => {
    const element = document.createElement("verify-element") as HTMLVerifyElement;
    element.setAttribute("default-country", "BR");
    document.body.append(element);
    const phone = element.querySelector<HTMLInputElement>('input[name="phone"]')!;
    expect(phone.placeholder).toBe("(11) 91234-5678");
    const country = element.querySelector<HTMLSelectElement>('select[name="country"]')!;
    country.value = "GB";
    country.dispatchEvent(new Event("change"));
    expect(phone.placeholder).toBe("Number without the country code");
  });

  it("formats the number while typing and keeps a typed country code", () => {
    const element = document.createElement("verify-element") as HTMLVerifyElement;
    element.setAttribute("default-country", "BR");
    document.body.append(element);
    const phone = element.querySelector<HTMLInputElement>('input[name="phone"]')!;
    phone.value = "11912345678";
    phone.dispatchEvent(new Event("input"));
    expect(phone.value).toBe("(11) 91234-5678");
    phone.value = "+4";
    phone.dispatchEvent(new Event("input"));
    expect(phone.value).toBe("+4");
  });

  it("keeps the channel order and selects the first channel", () => {
    const element = document.createElement("verify-element") as HTMLVerifyElement;
    element.setAttribute("channels", "whatsapp sms email");
    document.body.append(element);
    const order = () => Array.from(element.querySelectorAll<HTMLInputElement>('input[name="channel"]')).map((input) => input.value);
    const checked = () => element.querySelector<HTMLInputElement>('input[name="channel"]:checked')?.value;
    expect(order()).toEqual(["whatsapp", "sms", "email"]);
    expect(checked()).toBe("whatsapp");
    element.setAttribute("channels", "email sms whatsapp");
    expect(order()).toEqual(["email", "sms", "whatsapp"]);
    expect(checked()).toBe("email");
  });

  it("hides the country picker with hide-country and keeps the default country", () => {
    const element = document.createElement("verify-element") as HTMLVerifyElement;
    element.setAttribute("default-country", "BR");
    element.setAttribute("hide-country", "");
    document.body.append(element);
    expect(element.querySelector("select")).toBeNull();
    expect(element.querySelector<HTMLInputElement>('input[name="phone"]')!.labels?.[0]?.textContent).toBe("Phone number");
  });

  it("uses a custom phone format", () => {
    const element = document.createElement("verify-element") as HTMLVerifyElement;
    element.setAttribute("default-country", "PT");
    document.body.append(element);
    element.phoneFormat = { format: (value) => value.replace(/\D/g, "").replace(/(\d{3})(?=\d)/g, "$1-"), placeholder: () => "912-345-678" };
    const phone = element.querySelector<HTMLInputElement>('input[name="phone"]')!;
    expect(phone.placeholder).toBe("912-345-678");
    phone.value = "912345678";
    phone.dispatchEvent(new Event("input"));
    expect(phone.value).toBe("912-345-678");
  });

  it("labels each control, with ids unique per element", () => {
    const first = document.createElement("verify-element") as HTMLVerifyElement;
    const second = document.createElement("verify-element") as HTMLVerifyElement;
    document.body.append(first, second);
    for (const element of [first, second]) {
      expect(element.querySelector<HTMLInputElement>('input[name="phone"]')!.labels?.[0]?.textContent).toBe("Phone number");
      expect(element.querySelector("select")!.getAttribute("aria-label")).toBe("Country");
    }
    expect(first.querySelector('input[name="phone"]')!.id).not.toBe(second.querySelector('input[name="phone"]')!.id);
  });
});
