import { describe, expect, it } from "vitest";
import { libphonenumberFormat } from "./libphonenumber.js";

describe("libphonenumberFormat", () => {
  const format = libphonenumberFormat();

  it("formats national numbers for any country as they are typed", () => {
    expect(format.format("11912345678", "BR")).toBe("(11) 91234-5678");
    expect(format.format("02079460958", "GB")).toBe("020 7946 0958");
    expect(format.format("912345678", "PT")).toBe("912 345 678");
    expect(format.format("", "PT")).toBe("");
  });

  it("suggests an example mobile number per country", () => {
    expect(format.placeholder?.("PT")).toMatch(/^9\d{2} \d{3} \d{3}$/);
    expect(format.placeholder?.("GB")).toMatch(/^07/);
  });
});
