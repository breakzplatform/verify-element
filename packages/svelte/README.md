# @verify-element/svelte

Svelte 5 wrapper and plain action for `<verify-element>`.

```svelte
<script>
  import VerifyElement from "@verify-element/svelte/VerifyElement.svelte";
</script>

<VerifyElement endpoint="/verify" channels="sms whatsapp email" onverified={handleVerified} />
```

For zero-compile use, import `verifyElement` and apply it to a raw `<verify-element>` element.
