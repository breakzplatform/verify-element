<script lang="ts">
  import { verifyElement, type VerifyElementActionOptions } from "./index.js";

  let {
    endpoint,
    channels,
    defaultCountry,
    countries,
    lang,
    codeLength,
    cooldown,
    transport,
    messages,
    onverified,
    onsent,
    onerror,
    onstep
  }: VerifyElementActionOptions = $props();

  const options = $derived({
    endpoint,
    channels,
    defaultCountry,
    countries,
    lang,
    codeLength,
    cooldown,
    transport,
    messages,
    onverified,
    onsent,
    onerror,
    onstep
  });
</script>

<verify-element use:verifyElement={options}></verify-element>
