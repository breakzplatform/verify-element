import { VerifyElement } from "@verify-element/react";
import React from "react";
import { createRoot } from "react-dom/client";
import { createDemoTransport, setupDemoPage } from "./shared.js";

createRoot(document.getElementById("app")!).render(
  <VerifyElement channels="sms whatsapp email" lang="pt-BR" transport={createDemoTransport()} />
);
setupDemoPage();
