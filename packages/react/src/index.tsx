import { defineVerifyElement, type MessageOverrides, type SentDetail, type Step, type VerifiedDetail, type HTMLVerifyElement, type VerifyElementErrorDetail, type VerifyTransport } from "@verify-element/core";
import React, { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

defineVerifyElement();

export interface VerifyElementProps extends Omit<React.HTMLAttributes<HTMLVerifyElement>, "onError"> {
  endpoint?: string;
  channels?: string;
  defaultCountry?: string;
  countries?: string;
  lang?: string;
  codeLength?: number;
  cooldown?: number;
  transport?: VerifyTransport;
  messages?: MessageOverrides;
  onVerified?: (detail: VerifiedDetail) => void;
  onSent?: (detail: SentDetail) => void;
  onError?: (detail: VerifyElementErrorDetail) => void;
  onStep?: (detail: { step: Step }) => void;
}

export const VerifyElement = forwardRef<HTMLVerifyElement, VerifyElementProps>(function VerifyElement(props, forwardedRef) {
  const { endpoint, channels, defaultCountry, countries, lang, codeLength, cooldown, transport, messages, onVerified, onSent, onError, onStep, ...rest } = props;
  const ref = useRef<HTMLVerifyElement>(null);
  useImperativeHandle(forwardedRef, () => ref.current as HTMLVerifyElement, []);

  useEffect(() => {
    if (!ref.current) return;
    ref.current.transport = transport;
    ref.current.messages = messages;
  }, [transport, messages]);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const verified = (event: Event) => onVerified?.((event as CustomEvent<VerifiedDetail>).detail);
    const sent = (event: Event) => onSent?.((event as CustomEvent<SentDetail>).detail);
    const error = (event: Event) => onError?.((event as CustomEvent<VerifyElementErrorDetail>).detail);
    const step = (event: Event) => onStep?.((event as CustomEvent<{ step: Step }>).detail);
    element.addEventListener("verify-element:verified", verified);
    element.addEventListener("verify-element:sent", sent);
    element.addEventListener("verify-element:error", error);
    element.addEventListener("verify-element:step", step);
    return () => {
      element.removeEventListener("verify-element:verified", verified);
      element.removeEventListener("verify-element:sent", sent);
      element.removeEventListener("verify-element:error", error);
      element.removeEventListener("verify-element:step", step);
    };
  }, [onVerified, onSent, onError, onStep]);

  return React.createElement("verify-element", {
    ...rest,
    ref,
    endpoint,
    channels,
    lang,
    "default-country": defaultCountry,
    countries,
    "code-length": codeLength,
    cooldown
  });
});

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "verify-element": React.DetailedHTMLProps<React.HTMLAttributes<HTMLVerifyElement>, HTMLVerifyElement>;
    }
  }
}
