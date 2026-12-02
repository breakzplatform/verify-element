# @verify-element/react

React wrapper for `<verify-element>`.

```tsx
import { VerifyElement } from "@verify-element/react";

<VerifyElement endpoint="/verify" channels="sms whatsapp email" onVerified={(detail) => console.log(detail)} />;
```

The wrapper forwards refs to `HTMLVerifyElement`, maps props to attributes/properties, and maps custom events to callbacks.
