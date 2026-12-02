import type { Locale, MessageOverrides } from "./types.js";

export const messages = {
  en: {
    channelLabel: "Verification channel",
    countryLabel: "Country",
    phoneLabel: "Phone number",
    phonePlaceholder: "Number without the country code",
    emailLabel: "Email",
    codeLabel: "Verification code",
    sendCode: "Send code",
    verify: "Verify",
    sending: "Sending...",
    checking: "Checking...",
    sentTo: "We sent a code to {to} via {channel}.",
    resend: "Resend",
    resendIn: "Resend in {s}s",
    resendReady: "You can resend the code now.",
    changeNumber: "Change number",
    changeEmail: "Change email",
    verified: "Verified.",
    identifyAnnouncement: "Enter your destination.",
    codeSentAnnouncement: "Code sent to {to}.",
    verifiedAnnouncement: "Verification complete.",
    sms: "SMS",
    whatsapp: "WhatsApp",
    email: "Email",
    invalid_phone: "Enter a valid phone number.",
    invalid_email: "Enter a valid email.",
    invalid_code: "Invalid code. Check it and try again.",
    expired: "This code expired. Send a new one.",
    max_attempts: "Too many attempts. Send a new code.",
    rate_limited: "Try again in {s}s.",
    channel_unavailable: "This channel is unavailable.",
    blocked: "This destination is blocked.",
    server_error: "Verification is unavailable. Try again later.",
    network_error: "Network error. Check your connection and try again."
  },
  "pt-BR": {
    channelLabel: "Canal de verificação",
    countryLabel: "País",
    phoneLabel: "Telefone",
    phonePlaceholder: "Número sem o código do país",
    emailLabel: "E-mail",
    codeLabel: "Código de verificação",
    sendCode: "Enviar código",
    verify: "Verificar",
    sending: "Enviando...",
    checking: "Conferindo...",
    sentTo: "Enviamos um código para {to} via {channel}.",
    resend: "Reenviar",
    resendIn: "Reenviar em {s}s",
    resendReady: "Você já pode reenviar o código.",
    changeNumber: "Trocar número",
    changeEmail: "Trocar e-mail",
    verified: "Verificado.",
    identifyAnnouncement: "Digite seu destino.",
    codeSentAnnouncement: "Código enviado para {to}.",
    verifiedAnnouncement: "Verificação concluída.",
    sms: "SMS",
    whatsapp: "WhatsApp",
    email: "E-mail",
    invalid_phone: "Digite um telefone válido.",
    invalid_email: "Digite um e-mail válido.",
    invalid_code: "Código inválido. Confira e tente de novo.",
    expired: "Este código expirou. Envie um novo.",
    max_attempts: "Tentativas demais. Envie um novo código.",
    rate_limited: "Tente de novo em {s}s.",
    channel_unavailable: "Este canal não está disponível.",
    blocked: "Este destino está bloqueado.",
    server_error: "A verificação está indisponível. Tente mais tarde.",
    network_error: "Erro de rede. Confira sua conexão e tente de novo."
  }
} as const;

export function normalizeLocale(value?: string | null): Locale {
  return value?.toLowerCase().startsWith("pt") ? "pt-BR" : "en";
}

export function mergeMessages(locale: Locale, overrides?: MessageOverrides) {
  return { ...messages[locale], ...overrides?.[locale] };
}

export function formatMessage(template: string, values: Record<string, string | number> = {}) {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
}
