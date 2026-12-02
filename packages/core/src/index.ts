import { formatMessage, mergeMessages, normalizeLocale } from "./i18n.js";
import { buildE164, builtInPhoneFormat, countries, detectCountry, flagEmoji, isValidE164, nationalFromInternational } from "./phone.js";
import { injectStyles } from "./styles.js";
import type {
  Channel,
  CheckResult,
  ErrorCode,
  Locale,
  MessageOverrides,
  SentDetail,
  StartRequest,
  Step,
  PhoneFormat,
  VerifiedDetail,
  VerifyTransport
} from "./types.js";

export * from "./i18n.js";
export * from "./phone.js";
export * from "./types.js";

const validChannels: Channel[] = ["sms", "whatsapp", "email"];
let instanceCount = 0;

function parseChannels(value: string | null): Channel[] {
  const parsed = (value ?? "sms").split(/\s+/).filter((channel): channel is Channel => validChannels.includes(channel as Channel));
  return parsed.length > 0 ? parsed : ["sms"];
}

function clampInteger(value: string | null, fallback: number, min: number, max: number) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

function defaultTransport(endpoint: string): VerifyTransport {
  async function post(path: string, body: unknown) {
    const response = await fetch(`${endpoint.replace(/\/$/, "")}/${path}`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw json;
    return json;
  }
  return {
    start: (request) => post("start", request),
    check: (request) => post("check", request)
  };
}

export class HTMLVerifyElement extends HTMLElement {
  static observedAttributes = ["endpoint", "lang", "channels", "default-country", "countries", "code-length", "cooldown", "hide-country"];

  transport?: VerifyTransport;
  messages?: MessageOverrides;
  validatePhone?: (e164: string, iso: string) => boolean;

  private formatter: PhoneFormat = builtInPhoneFormat;
  get phoneFormat(): PhoneFormat {
    return this.formatter;
  }
  set phoneFormat(value: PhoneFormat | undefined) {
    this.formatter = value ?? builtInPhoneFormat;
    if (this.isConnected && this.step === "identify") this.render();
  }

  private readonly idPrefix = `ve-${++instanceCount}`;
  private step: Step = "identify";
  private locale: Locale = "en";
  private channel: Channel = "sms";
  private countryIso = "BR";
  private nationalValue = "";
  private emailValue = "";
  private codeValue = "";
  private sentTo = "";
  private sentChannel: Channel = "sms";
  private error?: { code: ErrorCode; retryAfter?: number };
  private busy = false;
  private cooldownRemaining = 0;
  private cooldownTimer?: ReturnType<typeof setInterval>;
  private abortController?: AbortController;
  private liveNode?: HTMLElement;

  get value() {
    return this.channel === "email" ? this.emailValue : this.currentPhone();
  }

  connectedCallback() {
    injectStyles(this.ownerDocument);
    this.locale = this.resolveLocale();
    this.countryIso = (this.getAttribute("default-country") ?? "BR").toUpperCase();
    this.channel = parseChannels(this.getAttribute("channels"))[0];
    this.ensureLiveNode();
    this.render();
  }

  disconnectedCallback() {
    this.stopCooldown();
    this.abortController?.abort();
  }

  attributeChangedCallback(name: string) {
    if (!this.isConnected) return;
    const previousLocale = this.locale;
    this.locale = this.resolveLocale();
    // The first channel listed is the default, so a new list starts on its first channel.
    const channels = parseChannels(this.getAttribute("channels"));
    if (name === "channels" || !channels.includes(this.channel)) this.channel = channels[0];
    this.countryIso = (this.getAttribute("default-country") ?? this.countryIso).toUpperCase();
    this.render();
    if (previousLocale !== this.locale) this.announceStep();
  }

  reset() {
    this.step = "identify";
    this.error = undefined;
    this.sentTo = "";
    this.codeValue = "";
    this.stopCooldown();
    this.emitStep();
    this.renderAndFocus();
  }

  focus() {
    this.querySelector<HTMLInputElement>(".ve-input")?.focus();
  }

  private resolveLocale(): Locale {
    const explicit = this.getAttribute("lang");
    const inherited = this.closest("[lang]")?.getAttribute("lang");
    return normalizeLocale(explicit ?? inherited ?? navigator.language);
  }

  private getText(key: string, values?: Record<string, string | number>) {
    const dictionary: Record<string, string> = mergeMessages(this.locale, this.messages);
    return formatMessage(dictionary[key] ?? key, values);
  }

  private currentPhone() {
    return buildE164(this.nationalValue, this.countryIso);
  }

  private allowedCountries() {
    const allowed = this.getAttribute("countries")?.split(/\s+/).filter(Boolean).map((iso) => iso.toUpperCase());
    const source = allowed?.length ? countries.filter((country) => allowed.includes(country.iso)) : countries;
    const displayNames = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames([this.locale], { type: "region" }) : undefined;
    return [...source].sort((left, right) => {
      if (left.iso === this.countryIso) return -1;
      if (right.iso === this.countryIso) return 1;
      return (displayNames?.of(left.iso) ?? left.iso).localeCompare(displayNames?.of(right.iso) ?? right.iso, this.locale);
    });
  }

  private countryName(iso: string) {
    const displayNames = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames([this.locale], { type: "region" }) : undefined;
    return displayNames?.of(iso) ?? iso;
  }

  private render() {
    const dictionary = mergeMessages(this.locale, this.messages);
    const channels = parseChannels(this.getAttribute("channels"));
    const codeLength = this.codeLength();
    this.innerHTML = `<div class="ve-card">${
      this.step === "identify" ? this.renderIdentify(channels, dictionary) : this.step === "code" ? this.renderCode(codeLength, dictionary) : this.renderVerified()
    }</div>`;
    this.ensureLiveNode();
    if (this.liveNode && this.liveNode.parentElement !== this) this.append(this.liveNode);
    this.bindEvents();
  }

  private renderIdentify(channels: Channel[], dictionary: Record<string, string>) {
    const errorId = this.error ? `${this.idPrefix}-identify-error` : undefined;
    const channelControls = channels.length > 1 ? `<fieldset class="ve-field"><legend class="ve-legend">${dictionary.channelLabel}</legend><div class="ve-segments">${channels.map((channel) => `<label class="ve-segment"><input type="radio" name="channel" value="${channel}" ${channel === this.channel ? "checked" : ""}><span>${dictionary[channel]}</span></label>`).join("")}</div></fieldset>` : "";
    const invalid = this.error ? `aria-invalid="true" aria-describedby="${errorId}"` : "";
    // Fields are a block with the label before the control, so the form reads in order without any CSS.
    const destination = this.channel === "email"
      ? `<div class="ve-field"><label class="ve-label" for="${this.idPrefix}-email">${dictionary.emailLabel}</label> <input class="ve-input" id="${this.idPrefix}-email" name="email" type="email" autocomplete="email" value="${this.escape(this.emailValue)}" ${invalid}></div>`
      : `<div class="ve-field"><label class="ve-label" for="${this.idPrefix}-phone">${dictionary.phoneLabel}</label> <span class="ve-row">${this.hasAttribute("hide-country") ? "" : `<select class="ve-select" name="country" aria-label="${this.escape(dictionary.countryLabel)}">${this.allowedCountries().map((country) => `<option value="${country.iso}" ${country.iso === this.countryIso ? "selected" : ""}>${flagEmoji(country.iso)} ${this.escape(this.countryName(country.iso))} +${country.dial}</option>`).join("")}</select> `}<input class="ve-input" id="${this.idPrefix}-phone" name="phone" type="tel" autocomplete="tel-national" inputmode="tel" placeholder="${this.escape(this.formatter.placeholder?.(this.countryIso) ?? dictionary.phonePlaceholder)}" style="flex:1 1 190px" value="${this.escape(this.nationalValue)}" ${invalid}></span></div>`;
    return `<form class="ve-form" data-ve-identify aria-busy="${this.busy}">${channelControls}${destination}${this.renderError(errorId)}<button class="ve-button ve-button-primary" type="submit" data-ve-submit data-ve-idle-label="${this.escape(dictionary.sendCode)}" data-ve-busy-label="${this.escape(dictionary.sending)}" ${this.busy ? "disabled" : ""}>${this.busy ? dictionary.sending : dictionary.sendCode}</button></form>`;
  }

  private renderCode(codeLength: number, dictionary: Record<string, string>) {
    const errorId = this.error ? `${this.idPrefix}-code-error` : undefined;
    const changeLabel = this.sentChannel === "email" ? dictionary.changeEmail : dictionary.changeNumber;
    return `<form class="ve-form" data-ve-code aria-busy="${this.busy}"><p class="ve-muted">${this.getText("sentTo", { to: this.escape(this.sentTo), channel: dictionary[this.sentChannel] })}</p><div class="ve-field"><label class="ve-label" for="${this.idPrefix}-code">${dictionary.codeLabel}</label> <input class="ve-input ve-code" id="${this.idPrefix}-code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="\\d*" maxlength="${codeLength}" value="${this.escape(this.codeValue)}" ${this.error ? `aria-invalid="true" aria-describedby="${errorId}"` : ""}></div>${this.renderError(errorId)}<div class="ve-row"><button class="ve-button ve-button-primary" type="submit" data-ve-submit data-ve-idle-label="${this.escape(dictionary.verify)}" data-ve-busy-label="${this.escape(dictionary.checking)}" ${this.busy ? "disabled" : ""}>${this.busy ? dictionary.checking : dictionary.verify}</button> <button class="ve-button" type="button" data-ve-resend ${this.cooldownRemaining > 0 || this.busy ? "disabled" : ""}>${this.resendText()}</button> <button class="ve-button" type="button" data-ve-change>${changeLabel}</button></div></form>`;
  }

  private renderVerified() {
    return `<div class="ve-form"><p class="ve-success" role="status" tabindex="-1">${this.getText("verified")}</p></div>`;
  }

  private renderError(id?: string) {
    if (!this.error || !id) return "";
    return `<p id="${id}" class="ve-error" role="alert">${this.getText(this.error.code, { s: this.error.retryAfter ?? this.cooldownRemaining })}</p>`;
  }

  private bindEvents() {
    this.querySelector<HTMLFormElement>("[data-ve-identify]")?.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.start();
    });
    this.querySelector<HTMLFormElement>("[data-ve-code]")?.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.check();
    });
    this.querySelectorAll<HTMLInputElement>('input[name="channel"]').forEach((input) => input.addEventListener("change", () => {
      this.channel = input.value as Channel;
      this.error = undefined;
      this.renderAndFocus();
    }));
    const phoneInput = this.querySelector<HTMLInputElement>('input[name="phone"]');
    const countrySelect = this.querySelector<HTMLSelectElement>('select[name="country"]');
    const dictionary = mergeMessages(this.locale, this.messages);
    const showCountry = (iso: string) => {
      this.countryIso = iso;
      if (countrySelect) countrySelect.value = iso;
      if (phoneInput) phoneInput.placeholder = this.formatter.placeholder?.(iso) ?? dictionary.phonePlaceholder;
    };
    countrySelect?.addEventListener("change", () => {
      showCountry(countrySelect.value);
      if (!phoneInput) return;
      this.nationalValue = this.formatter.format(phoneInput.value, this.countryIso);
      phoneInput.value = this.nationalValue;
    });
    phoneInput?.addEventListener("input", () => {
      const typed = phoneInput.value;
      const detected = detectCountry(typed, this.countryIso);
      if (detected) {
        showCountry(detected.iso);
        this.nationalValue = this.formatter.format(nationalFromInternational(typed, detected.iso), detected.iso);
        phoneInput.value = this.nationalValue;
        phoneInput.setSelectionRange(phoneInput.value.length, phoneInput.value.length);
        return;
      }
      // "+" or "00" with no country matched yet: the code is still being typed, so leave it.
      if (/^\s*(\+|00)/.test(typed)) {
        this.nationalValue = typed;
        return;
      }
      // Reformat, keeping the caret after the same number of digits as before.
      const caret = phoneInput.selectionStart ?? typed.length;
      const digitsBeforeCaret = typed.slice(0, caret).replace(/\D/g, "").length;
      this.nationalValue = this.formatter.format(typed, this.countryIso);
      phoneInput.value = this.nationalValue;
      let position = 0;
      for (let seen = 0; position < this.nationalValue.length && seen < digitsBeforeCaret; position++) {
        if (/\d/.test(this.nationalValue[position])) seen++;
      }
      phoneInput.setSelectionRange(position, position);
    });
    this.querySelector<HTMLInputElement>('input[name="email"]')?.addEventListener("input", (event) => {
      this.emailValue = (event.currentTarget as HTMLInputElement).value;
    });
    const codeInput = this.querySelector<HTMLInputElement>('input[name="code"]');
    codeInput?.addEventListener("input", () => {
      codeInput.value = codeInput.value.replace(/\D/g, "");
      this.codeValue = codeInput.value;
      if (codeInput.value.length >= this.codeLength()) void this.check();
    });
    codeInput?.addEventListener("paste", () => queueMicrotask(() => {
      codeInput.value = codeInput.value.replace(/\D/g, "");
      this.codeValue = codeInput.value;
    }));
    this.querySelector("[data-ve-resend]")?.addEventListener("click", () => void this.start());
    this.querySelector("[data-ve-change]")?.addEventListener("click", () => {
      this.step = "identify";
      this.error = undefined;
      this.abortController?.abort();
      this.emitStep();
      this.renderAndFocus();
    });
  }

  private async start() {
    if (this.busy) return;
    const errorStep = this.step;
    this.readIdentifyValues();
    if (this.error) {
      this.error = undefined;
      this.render();
    }
    const to = this.channel === "email" ? this.emailValue.trim() : this.currentPhone();
    if (this.channel === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return this.showError("invalid_email", errorStep);
    if (this.channel !== "email" && (!isValidE164(to) || this.validatePhone?.(to, this.countryIso) === false)) return this.showError("invalid_phone", errorStep);
    this.busy = true;
    this.updateBusyState();
    try {
      const result = await this.activeTransport().start({ to, channel: this.channel, locale: this.locale });
      this.sentTo = result.to;
      this.sentChannel = result.channel;
      this.step = "code";
      this.codeValue = "";
      this.cooldownRemaining = result.retryAfter ?? this.cooldown();
      this.emit("verify-element:sent", { to: result.to, channel: result.channel, retryAfter: this.cooldownRemaining } satisfies SentDetail);
      this.emitStep();
      this.busy = false;
      this.startCooldown();
      this.startWebOtp();
      this.renderAndFocus();
      this.announce(this.getText("codeSentAnnouncement", { to: this.sentTo }));
      return;
    } catch (error) {
      this.applyTransportError(error, errorStep);
    } finally {
      this.busy = false;
      this.updateBusyState();
    }
  }

  private async check() {
    if (this.busy) return;
    const codeInput = this.querySelector<HTMLInputElement>('input[name="code"]');
    const code = codeInput?.value.replace(/\D/g, "") ?? this.codeValue;
    this.codeValue = code;
    if (!new RegExp(`^\\d{${this.codeLength()}}$`).test(code)) return;
    this.busy = true;
    if (this.error) {
      this.error = undefined;
      this.render();
    }
    this.updateBusyState();
    try {
      const result = await this.activeTransport().check({ to: this.sentTo, code }) as CheckResult;
      this.step = "verified";
      this.stopCooldown();
      this.emit("verify-element:verified", { to: result.to, channel: result.channel, result } satisfies VerifiedDetail);
      this.emitStep();
      this.busy = false;
      this.renderAndFocus();
      this.announce(this.getText("verifiedAnnouncement"));
      return;
    } catch (error) {
      this.applyTransportError(error, "code");
    } finally {
      this.busy = false;
      this.updateBusyState();
    }
  }

  private readIdentifyValues() {
    this.channel = (this.querySelector<HTMLInputElement>('input[name="channel"]:checked')?.value as Channel | undefined) ?? this.channel;
    this.countryIso = this.querySelector<HTMLSelectElement>('select[name="country"]')?.value ?? this.countryIso;
    this.nationalValue = this.querySelector<HTMLInputElement>('input[name="phone"]')?.value ?? this.nationalValue;
    this.emailValue = this.querySelector<HTMLInputElement>('input[name="email"]')?.value ?? this.emailValue;
    this.codeValue = this.querySelector<HTMLInputElement>('input[name="code"]')?.value.replace(/\D/g, "") ?? this.codeValue;
  }

  private activeTransport() {
    const endpoint = this.getAttribute("endpoint");
    if (this.transport) return this.transport;
    if (!endpoint) throw { error: { code: "server_error" } };
    return defaultTransport(endpoint);
  }

  private applyTransportError(error: unknown, step: Step) {
    const payload = error as { error?: { code?: ErrorCode; retryAfter?: number } };
    const code = payload.error?.code ?? "network_error";
    this.showError(code, step, payload.error?.retryAfter);
  }

  private showError(code: ErrorCode, step: Step, retryAfter?: number) {
    this.error = { code, retryAfter };
    if (retryAfter) this.cooldownRemaining = retryAfter;
    this.emit("verify-element:error", { code, step, retryAfter });
    this.renderAndFocusError(step);
  }

  private startCooldown() {
    this.stopCooldown();
    this.updateResendButton();
    this.cooldownTimer = setInterval(() => {
      this.cooldownRemaining = Math.max(0, this.cooldownRemaining - 1);
      this.updateResendButton();
      if (this.cooldownRemaining === 0) {
        this.stopCooldown();
        this.announce(this.getText("resendReady"));
      }
    }, 1000);
  }

  private stopCooldown() {
    if (this.cooldownTimer) clearInterval(this.cooldownTimer);
    this.cooldownTimer = undefined;
  }

  private startWebOtp() {
    this.abortController?.abort();
    if (this.sentChannel !== "sms" || !("OTPCredential" in window) || !navigator.credentials) return;
    this.abortController = new AbortController();
    void navigator.credentials.get({ otp: { transport: ["sms"] }, signal: this.abortController.signal } as CredentialRequestOptions).then((credential) => {
      const code = (credential as Credential & { code?: string } | null)?.code;
      const input = this.querySelector<HTMLInputElement>('input[name="code"]');
      if (code && input) {
        input.value = code;
        this.codeValue = code;
        void this.check();
      }
    }).catch(() => undefined);
  }

  private codeLength() {
    return clampInteger(this.getAttribute("code-length"), 6, 4, 10);
  }

  private cooldown() {
    return Math.max(0, clampInteger(this.getAttribute("cooldown"), 30, 0, 3600));
  }

  private renderAndFocus() {
    const step = this.step;
    this.render();
    queueMicrotask(() => {
      if (step === "verified") this.querySelector<HTMLElement>(".ve-success")?.focus();
      else this.focus();
    });
  }

  private renderAndFocusError(step: Step) {
    this.render();
    queueMicrotask(() => {
      if (step === "code") {
        const input = this.querySelector<HTMLInputElement>('input[name="code"]');
        input?.focus();
        input?.select();
      } else {
        const input = this.channel === "email"
          ? this.querySelector<HTMLInputElement>('input[name="email"]')
          : this.querySelector<HTMLInputElement>('input[name="phone"]');
        input?.focus();
      }
    });
  }

  private emitStep() {
    this.emit("verify-element:step", { step: this.step });
  }

  private announceStep() {
    const key = this.step === "identify" ? "identifyAnnouncement" : this.step === "verified" ? "verifiedAnnouncement" : "codeSentAnnouncement";
    this.announce(this.getText(key, { to: this.sentTo }));
  }

  private announce(text: string) {
    this.ensureLiveNode();
    if (this.liveNode) this.liveNode.textContent = text;
  }

  private ensureLiveNode() {
    if (this.liveNode) return;
    this.liveNode = this.ownerDocument.createElement("div");
    this.liveNode.className = "ve-sr";
    this.liveNode.setAttribute("aria-live", "polite");
    this.liveNode.dataset.veLive = "";
  }

  private updateBusyState() {
    this.querySelectorAll<HTMLFormElement>(".ve-form").forEach((form) => form.setAttribute("aria-busy", String(this.busy)));
    const submit = this.querySelector<HTMLButtonElement>("[data-ve-submit]");
    if (submit) {
      submit.disabled = this.busy;
      submit.textContent = this.busy ? submit.dataset.veBusyLabel ?? submit.textContent : submit.dataset.veIdleLabel ?? submit.textContent;
    }
    this.updateResendButton();
  }

  private updateResendButton() {
    const button = this.querySelector<HTMLButtonElement>("[data-ve-resend]");
    if (!button) return;
    button.disabled = this.cooldownRemaining > 0 || this.busy;
    button.textContent = this.resendText();
  }

  private resendText() {
    return this.cooldownRemaining > 0 ? this.getText("resendIn", { s: this.cooldownRemaining }) : this.getText("resend");
  }

  private emit(name: string, detail: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private escape(value: string) {
    return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[char] ?? char);
  }
}

export function defineVerifyElement(tagName = "verify-element") {
  if (!customElements.get(tagName)) customElements.define(tagName, HTMLVerifyElement);
}
