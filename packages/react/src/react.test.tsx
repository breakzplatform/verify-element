import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { StartRequest } from "@verify-element/core";
import { VerifyElement } from "./index.js";

describe("React wrapper", () => {
  it("passes props and receives events", async () => {
    const onSent = vi.fn();
    const transport = {
      start: vi.fn(async (request: StartRequest) => ({ status: "pending" as const, to: request.to, channel: request.channel, retryAfter: 1 })),
      check: vi.fn()
    };
    render(<VerifyElement channels="sms email" defaultCountry="BR" transport={transport} onSent={onSent} />);
    fireEvent.change(screen.getByLabelText(/phone/i), { target: { value: "11999999999" } });
    fireEvent.click(screen.getByText("Send code"));
    await waitFor(() => expect(onSent).toHaveBeenCalledWith(expect.objectContaining({ to: "+5511999999999" })));
  });
});
