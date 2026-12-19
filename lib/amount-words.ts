import Decimal from "decimal.js";

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function twoDigits(n: number): string {
  if (n < 20) return ONES[n]!;
  return (TENS[Math.floor(n / 10)]! + (n % 10 ? " " + ONES[n % 10] : "")).trim();
}
function threeDigits(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", rest ? twoDigits(rest) : ""].filter(Boolean).join(" ");
}

/** Integer to words in the Indian system (Crore, Lakh, Thousand). */
export function numberToIndianWords(num: number | bigint): string {
  let n = BigInt(num);
  if (n === 0n) return "Zero";
  const parts: string[] = [];
  const crore = n / 10000000n;
  n %= 10000000n;
  if (crore > 0n) parts.push(`${crore >= 1000n ? numberToIndianWords(crore) : threeDigits(Number(crore))} Crore`);
  const lakh = Number(n / 100000n);
  n %= 100000n;
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  const thousand = Number(n / 1000n);
  n %= 1000n;
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (n > 0n) parts.push(threeDigits(Number(n)));
  return parts.join(" ");
}

/** "Rupees Twenty Two Lakh Fourteen Thousand Five Hundred Sixty Six and Fifty Paise Only" */
export function amountInWords(value: Decimal.Value): string {
  const d = new Decimal(value).abs().toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const rupees = BigInt(d.floor().toFixed(0));
  const paise = d.sub(d.floor()).mul(100).toNumber();
  let s = `Rupees ${numberToIndianWords(rupees)}`;
  if (paise > 0) s += ` and ${twoDigits(Math.round(paise))} Paise`;
  return (new Decimal(value).isNegative() ? "Minus " : "") + s + " Only";
}
