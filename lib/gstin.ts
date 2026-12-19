/** GST state codes (as used in GSTIN first two digits). */
export const GST_STATES: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh",
  "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh",
  "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur",
  "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal",
  "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat",
  "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra", "29": "Karnataka",
  "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry",
  "35": "Andaman and Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
  "97": "Other Territory", "99": "Centre Jurisdiction",
};

const CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** Compute the 15th (check) character for the first 14 characters of a GSTIN. */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = CHARSET.indexOf(first14[i]!);
    if (v < 0) throw new Error("Invalid character in GSTIN");
    const product = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return CHARSET[(36 - (sum % 36)) % 36]!;
}

export type GstinCheck =
  | { valid: true; stateCode: string; stateName: string; pan: string }
  | { valid: false; error: string };

/** Validate GSTIN format, state code and checksum. Returns plain-language errors. */
export function validateGstin(raw: string): GstinCheck {
  const g = raw.trim().toUpperCase();
  if (g.length !== 15) return { valid: false, error: `GSTIN must be 15 characters (got ${g.length}).` };
  if (!GSTIN_RE.test(g)) return { valid: false, error: "GSTIN format is not valid (expected e.g. 24AAACS1234A1Z5)." };
  const stateCode = g.slice(0, 2);
  const stateName = GST_STATES[stateCode];
  if (!stateName) return { valid: false, error: `State code ${stateCode} is not a valid GST state code.` };
  if (gstinCheckChar(g.slice(0, 14)) !== g[14]) {
    return { valid: false, error: "GSTIN checksum does not match — please re-check the number." };
  }
  return { valid: true, stateCode, stateName, pan: g.slice(2, 12) };
}

/** Plain-language check that a GSTIN belongs to the given state. */
export function gstinMatchesState(gstin: string, stateCode: string): string | null {
  const code = gstin.trim().slice(0, 2);
  if (code === stateCode) return null;
  return `GSTIN state code ${code} does not match billing state ${GST_STATES[stateCode] ?? stateCode}.`;
}

export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
