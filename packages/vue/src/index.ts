import { defineVerifyElement, type MessageOverrides, type HTMLVerifyElement, type VerifyTransport } from "@verify-element/core";
import { defineComponent, h, onMounted, onUnmounted, ref, watch } from "vue";

defineVerifyElement();

export const VerifyElement = defineComponent({
  name: "VerifyElement",
  props: {
    endpoint: String,
    channels: String,
    defaultCountry: String,
    countries: String,
    lang: String,
    codeLength: Number,
    cooldown: Number,
    transport: Object,
    messages: Object,
    class: String,
    style: [String, Object, Array]
  },
  emits: ["verified", "sent", "error", "step"],
  setup(props, { emit, expose }) {
    const el = ref<HTMLVerifyElement>();
    const applyObjectProps = () => {
      if (!el.value) return;
      el.value.transport = props.transport as VerifyTransport | undefined;
      el.value.messages = props.messages as MessageOverrides | undefined;
    };
    const listeners: Array<[string, EventListener]> = [
      ["verify-element:verified", (event) => emit("verified", (event as CustomEvent).detail)],
      ["verify-element:sent", (event) => emit("sent", (event as CustomEvent).detail)],
      ["verify-element:error", (event) => emit("error", (event as CustomEvent).detail)],
      ["verify-element:step", (event) => emit("step", (event as CustomEvent).detail)]
    ];
    onMounted(() => {
      applyObjectProps();
      listeners.forEach(([name, listener]) => el.value?.addEventListener(name, listener));
    });
    onUnmounted(() => listeners.forEach(([name, listener]) => el.value?.removeEventListener(name, listener)));
    watch(() => [props.transport, props.messages], applyObjectProps);
    expose({ reset: () => el.value?.reset(), focus: () => el.value?.focus(), el });
    return () => h("verify-element", {
      ref: el,
      endpoint: props.endpoint,
      channels: props.channels,
      "default-country": props.defaultCountry,
      countries: props.countries,
      lang: props.lang,
      "code-length": props.codeLength,
      cooldown: props.cooldown,
      class: props.class,
      style: props.style
    });
  }
});
