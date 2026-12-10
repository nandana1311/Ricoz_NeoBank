const DECIMAL_PATTERN = /^(-)?(\d+)(?:\.(\d+))?$/;
const integerFormatter = new Intl.NumberFormat("en-IN");
const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

// Amounts arrive as Decimal128 strings; parse with BigInt to avoid float drift.
export function toPaise(value) {
  if (typeof value !== "string") {
    return null;
  }
  const match = DECIMAL_PATTERN.exec(value.trim());
  if (!match) {
    return null;
  }
  const [, sign, whole, fraction = ""] = match;
  const padded = `${fraction}000`;
  let paise = BigInt(whole) * 100n + BigInt(padded.slice(0, 2));
  if (Number(padded[2]) >= 5) {
    paise += 1n;
  }
  return sign && paise !== 0n ? -paise : paise;
}

export function formatInr(value, { fallback = "—" } = {}) {
  const paise = toPaise(value);
  if (paise === null) {
    return fallback;
  }
  const negative = paise < 0n;
  const absolute = negative ? -paise : paise;
  const rupees = integerFormatter.format(absolute / 100n);
  const fraction = String(absolute % 100n).padStart(2, "0");
  return `${negative ? "-" : ""}₹${rupees}.${fraction}`;
}

export function formatDate(value, { fallback = "Not set" } = {}) {
  if (typeof value !== "string" || !value) {
    return fallback;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : dateFormatter.format(date);
}
