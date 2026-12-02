import type { PhoneFormat } from "./types.js";
export interface CountryInfo {
  iso: string;
  dial: string;
  trunk?: "0";
}

export const countries: CountryInfo[] = [
  ["AF", "93", "0"], ["AL", "355", "0"], ["DZ", "213", "0"], ["AS", "1"], ["AD", "376"], ["AO", "244"], ["AI", "1"], ["AG", "1"],
  ["AR", "54", "0"], ["AM", "374", "0"], ["AW", "297"], ["AU", "61", "0"], ["AT", "43", "0"], ["AZ", "994", "0"], ["BS", "1"], ["BH", "973"],
  ["BD", "880", "0"], ["BB", "1"], ["BY", "375", "0"], ["BE", "32", "0"], ["BZ", "501"], ["BJ", "229"], ["BM", "1"], ["BT", "975"],
  ["BO", "591"], ["BA", "387", "0"], ["BW", "267"], ["BR", "55", "0"], ["IO", "246"], ["VG", "1"], ["BN", "673"], ["BG", "359", "0"],
  ["BF", "226"], ["BI", "257"], ["KH", "855", "0"], ["CM", "237"], ["CA", "1"], ["CV", "238"], ["KY", "1"], ["CF", "236"], ["TD", "235"],
  ["CL", "56"], ["CN", "86"], ["CX", "61"], ["CC", "61"], ["CO", "57"], ["KM", "269"], ["CG", "242"], ["CD", "243"], ["CK", "682"],
  ["CR", "506"], ["CI", "225"], ["HR", "385", "0"], ["CU", "53"], ["CW", "599"], ["CY", "357"], ["CZ", "420"], ["DK", "45"], ["DJ", "253"],
  ["DM", "1"], ["DO", "1"], ["EC", "593", "0"], ["EG", "20", "0"], ["SV", "503"], ["GQ", "240"], ["ER", "291"], ["EE", "372"],
  ["SZ", "268"], ["ET", "251", "0"], ["FK", "500"], ["FO", "298"], ["FJ", "679"], ["FI", "358", "0"], ["FR", "33", "0"], ["GF", "594"],
  ["PF", "689"], ["GA", "241"], ["GM", "220"], ["GE", "995", "0"], ["DE", "49", "0"], ["GH", "233", "0"], ["GI", "350"], ["GR", "30"],
  ["GL", "299"], ["GD", "1"], ["GP", "590"], ["GU", "1"], ["GT", "502"], ["GG", "44"], ["GN", "224"], ["GW", "245"], ["GY", "592"],
  ["HT", "509"], ["HN", "504"], ["HK", "852"], ["HU", "36", "0"], ["IS", "354"], ["IN", "91", "0"], ["ID", "62", "0"], ["IR", "98", "0"],
  ["IQ", "964", "0"], ["IE", "353", "0"], ["IM", "44"], ["IL", "972", "0"], ["IT", "39"], ["JM", "1"], ["JP", "81", "0"], ["JE", "44"],
  ["JO", "962", "0"], ["KZ", "7", "0"], ["KE", "254", "0"], ["KI", "686"], ["XK", "383"], ["KW", "965"], ["KG", "996", "0"], ["LA", "856", "0"],
  ["LV", "371"], ["LB", "961", "0"], ["LS", "266"], ["LR", "231"], ["LY", "218", "0"], ["LI", "423"], ["LT", "370"], ["LU", "352"],
  ["MO", "853"], ["MG", "261", "0"], ["MW", "265"], ["MY", "60", "0"], ["MV", "960"], ["ML", "223"], ["MT", "356"], ["MH", "692"],
  ["MQ", "596"], ["MR", "222"], ["MU", "230"], ["YT", "262"], ["MX", "52"], ["FM", "691"], ["MD", "373", "0"], ["MC", "377"], ["MN", "976"],
  ["ME", "382", "0"], ["MS", "1"], ["MA", "212", "0"], ["MZ", "258"], ["MM", "95", "0"], ["NA", "264", "0"], ["NR", "674"], ["NP", "977"],
  ["NL", "31", "0"], ["NC", "687"], ["NZ", "64", "0"], ["NI", "505"], ["NE", "227"], ["NG", "234", "0"], ["NU", "683"], ["NF", "672"],
  ["KP", "850"], ["MK", "389", "0"], ["MP", "1"], ["NO", "47"], ["OM", "968"], ["PK", "92", "0"], ["PW", "680"], ["PS", "970", "0"],
  ["PA", "507"], ["PG", "675"], ["PY", "595"], ["PE", "51"], ["PH", "63", "0"], ["PL", "48"], ["PT", "351"], ["PR", "1"], ["QA", "974"],
  ["RE", "262"], ["RO", "40", "0"], ["RU", "7", "0"], ["RW", "250"], ["BL", "590"], ["SH", "290"], ["KN", "1"], ["LC", "1"], ["MF", "590"],
  ["PM", "508"], ["VC", "1"], ["WS", "685"], ["SM", "378"], ["ST", "239"], ["SA", "966", "0"], ["SN", "221"], ["RS", "381", "0"],
  ["SC", "248"], ["SL", "232"], ["SG", "65"], ["SX", "1"], ["SK", "421"], ["SI", "386", "0"], ["SB", "677"], ["SO", "252"], ["ZA", "27", "0"],
  ["KR", "82", "0"], ["SS", "211"], ["ES", "34"], ["LK", "94", "0"], ["SD", "249", "0"], ["SR", "597"], ["SJ", "47"], ["SE", "46", "0"],
  ["CH", "41", "0"], ["SY", "963", "0"], ["TW", "886", "0"], ["TJ", "992"], ["TZ", "255", "0"], ["TH", "66", "0"], ["TL", "670"], ["TG", "228"],
  ["TK", "690"], ["TO", "676"], ["TT", "1"], ["TN", "216"], ["TR", "90", "0"], ["TM", "993"], ["TC", "1"], ["TV", "688"], ["UG", "256", "0"],
  ["UA", "380", "0"], ["AE", "971", "0"], ["GB", "44", "0"], ["US", "1"], ["UY", "598"], ["UZ", "998", "0"], ["VU", "678"], ["VA", "39"],
  ["VE", "58"], ["VN", "84", "0"], ["VI", "1"], ["WF", "681"], ["EH", "212"], ["YE", "967"], ["ZM", "260", "0"], ["ZW", "263", "0"]
].map(([iso, dial, trunk]) => ({ iso, dial, trunk } as CountryInfo));

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

export function buildE164(nationalValue: string, iso: string): string {
  const country = countries.find((item) => item.iso === iso.toUpperCase()) ?? countries[0];
  let national = digitsOnly(nationalValue);
  if (country.trunk === "0" && national.startsWith("0")) {
    national = national.slice(1);
  }
  return `+${country.dial}${national}`;
}

export function isValidE164(value: string): boolean {
  if (!/^\+[1-9]\d{7,14}$/.test(value)) return false;
  return value.slice(1).length >= 8;
}

export function detectCountry(value: string, preferredIso = "BR"): CountryInfo | undefined {
  const normalized = value.trim().startsWith("+")
    ? digitsOnly(value)
    : value.trim().startsWith("00")
      ? digitsOnly(value).slice(2)
      : "";
  if (!normalized) return undefined;
  const matches = countries
    .filter((country) => normalized.startsWith(country.dial))
    .sort((left, right) => right.dial.length - left.dial.length);
  const longestLength = matches[0]?.dial.length;
  const longest = matches.filter((country) => country.dial.length === longestLength);
  const sharedDialPrimary: Record<string, string> = { "1": "US", "7": "RU", "39": "IT", "44": "GB", "47": "NO", "61": "AU", "212": "MA", "262": "RE", "590": "GP" };
  return longest.find((country) => country.iso === preferredIso.toUpperCase())
    ?? longest.find((country) => country.iso === sharedDialPrimary[country.dial])
    ?? longest[0];
}

export function nationalFromInternational(value: string, iso: string): string {
  const country = countries.find((item) => item.iso === iso.toUpperCase());
  const digits = value.trim().startsWith("00") ? digitsOnly(value).slice(2) : digitsOnly(value);
  return country && digits.startsWith(country.dial) ? digits.slice(country.dial.length) : digits;
}

/**
 * Formats a national number as it is typed. Brazil and the NANP (US, CA) get their usual masks;
 * other countries get digits in groups of three, since their formats vary too much without
 * full phone metadata.
 */
export function formatNational(value: string, iso: string): string {
  const digits = digitsOnly(value);
  if (!digits) return "";
  const country = iso.toUpperCase();
  if (country === "BR") {
    const area = digits.slice(0, 2);
    const rest = digits.slice(2, 11);
    if (digits.length <= 2) return `(${area}`;
    if (rest.length <= 4) return `(${area}) ${rest}`;
    // Mobile numbers have nine digits after the area code, landlines eight.
    const split = rest.length === 9 ? 5 : 4;
    return `(${area}) ${rest.slice(0, split)}-${rest.slice(split)}`;
  }
  if (country === "US" || country === "CA") {
    const ten = digits.slice(0, 10);
    if (ten.length <= 3) return `(${ten}`;
    if (ten.length <= 6) return `(${ten.slice(0, 3)}) ${ten.slice(3)}`;
    return `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`;
  }
  return digits.replace(/(\d{3})(?=\d)/g, "$1 ");
}

/** An example number for the countries formatNational knows; undefined for the rest. */
export function examplePhone(iso: string): string | undefined {
  const examples: Record<string, string> = { BR: "(11) 91234-5678", US: "(201) 555-0123", CA: "(204) 555-0123" };
  return examples[iso.toUpperCase()];
}

export function flagEmoji(iso: string): string {
  return iso
    .toUpperCase()
    .replace(/./g, (char) => String.fromCodePoint(127397 + char.charCodeAt(0)));
}

export const builtInPhoneFormat: PhoneFormat = { format: formatNational, placeholder: examplePhone };
