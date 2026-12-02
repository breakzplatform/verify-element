# @verify-element/core

Framework-free custom element for phone and email verification.

```ts
import { defineVerifyElement } from "@verify-element/core";

defineVerifyElement();
```

```html
<verify-element endpoint="/verify" channels="sms whatsapp email"></verify-element>
```

The element uses Light DOM, `ve-*` classes, visible labels, one-time-code autocomplete, a polite live region, and custom properties for all visual values. Object properties: `transport`, `messages`, and `validatePhone`. Methods: `reset()` and `focus()`.
