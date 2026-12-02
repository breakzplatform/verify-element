// Full phone formatting for every country, from libphonenumber-js (an optional peer dependency).
// Kept out of the main entry so the element itself stays dependency-free.
import { AsYouType, getExampleNumber, type CountryCode } from "libphonenumber-js/min";
import examples from "libphonenumber-js/mobile/examples";
import { digitsOnly } from "./phone.js";
import type { PhoneFormat } from "./types.js";

export function libphonenumberFormat(): PhoneFormat {
  return {
    format(national, iso) {
      const digits = digitsOnly(national);
      return digits ? new AsYouType(iso as CountryCode).input(digits) : "";
    },
    placeholder(iso) {
      return getExampleNumber(iso as CountryCode, examples)?.formatNational();
    }
  };
}
