import { defineVerifyElement, type MessageOverrides, type HTMLVerifyElement, type VerifyTransport } from "@verify-element/core";
export type * from "@verify-element/core";

defineVerifyElement();

export interface VerifyElementActionOptions {
  endpoint?: string;
  channels?: string;
  defaultCountry?: string;
  countries?: string;
  lang?: string;
  codeLength?: number;
  cooldown?: number;
  transport?: VerifyTransport;
  messages?: MessageOverrides;
  onverified?: (detail: unknown) => void;
  onsent?: (detail: unknown) => void;
  onerror?: (detail: unknown) => void;
  onstep?: (detail: unknown) => void;
}

export function verifyElement(node: HTMLVerifyElement, options: VerifyElementActionOptions = {}) {
  const listeners = new Map<string, EventListener>();
  const apply = (next: VerifyElementActionOptions) => {
    setAttribute(node, "endpoint", next.endpoint);
    setAttribute(node, "channels", next.channels);
    setAttribute(node, "default-country", next.defaultCountry);
    setAttribute(node, "countries", next.countries);
    setAttribute(node, "lang", next.lang);
    setAttribute(node, "code-length", next.codeLength);
    setAttribute(node, "cooldown", next.cooldown);
    node.transport = next.transport;
    node.messages = next.messages;
  };
  const bind = (name: string, callback?: (detail: unknown) => void) => {
    const previous = listeners.get(name);
    if (previous) node.removeEventListener(name, previous);
    if (!callback) return;
    const listener = (event: Event) => callback((event as CustomEvent).detail);
    listeners.set(name, listener);
    node.addEventListener(name, listener);
  };
  const update = (next: VerifyElementActionOptions = {}) => {
    apply(next);
    bind("verify-element:verified", next.onverified);
    bind("verify-element:sent", next.onsent);
    bind("verify-element:error", next.onerror);
    bind("verify-element:step", next.onstep);
  };
  update(options);
  return {
    update,
    destroy() {
      listeners.forEach((listener, name) => node.removeEventListener(name, listener));
    }
  };
}

function setAttribute(node: Element, name: string, value: string | number | undefined) {
  if (value === undefined || value === null) node.removeAttribute(name);
  else node.setAttribute(name, String(value));
}
