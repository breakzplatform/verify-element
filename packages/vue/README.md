# @verify-element/vue

Vue 3 wrapper for `<verify-element>`.

```ts
import { VerifyElement } from "@verify-element/vue";
```

```vue
<VerifyElement endpoint="/verify" channels="sms whatsapp email" @verified="onVerified" />
```

If you use the raw tag, configure `compilerOptions.isCustomElement` for `verify-element`.
