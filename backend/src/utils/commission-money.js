const CURRENCY = 'INR';
const MONEY_SCALE = 2;
const PERCENTAGE_SCALE = 18;
const MONEY_FACTOR = 10n ** BigInt(MONEY_SCALE);
const PERCENTAGE_FACTOR = 10n ** BigInt(PERCENTAGE_SCALE);
const MAX_MONEY_INTEGER_DIGITS = 32;
const MAX_PERCENTAGE_INTEGER_DIGITS = 16;

function parseUnsignedDecimal(value, scale, maxIntegerDigits) {
  if (
    typeof value !== 'string' ||
    value.length > maxIntegerDigits + scale + 1
  ) {
    return null;
  }

  const match = /^(0|[1-9]\d*)(?:\.(\d+))?$/.exec(value);
  if (
    !match ||
    match[1].length > maxIntegerDigits ||
    (match[2] !== undefined && match[2].length > scale)
  ) {
    return null;
  }

  const fraction = (match[2] || '').padEnd(scale, '0');
  return BigInt(match[1]) * 10n ** BigInt(scale) +
    BigInt(fraction || '0');
}

function parseMoney(value) {
  const units = parseUnsignedDecimal(
    value,
    MONEY_SCALE,
    MAX_MONEY_INTEGER_DIGITS,
  );
  return units !== null && units > 0n ? units : null;
}

function parsePercentage(value) {
  const units = parseUnsignedDecimal(
    value,
    PERCENTAGE_SCALE,
    MAX_PERCENTAGE_INTEGER_DIGITS,
  );
  return units !== null && units > 0n ? units : null;
}

function formatUnits(units, scale) {
  if (typeof units !== 'bigint' || units < 0n) {
    throw new TypeError('Decimal units must be a non-negative bigint.');
  }

  const factor = 10n ** BigInt(scale);
  const whole = (units / factor).toString();
  const fraction = (units % factor).toString().padStart(scale, '0');
  return fraction ? `${whole}.${fraction}` : whole;
}

function formatMoney(units) {
  return formatUnits(units, MONEY_SCALE);
}

function formatPercentage(units) {
  const value = formatUnits(units, PERCENTAGE_SCALE);
  if (!value.includes('.')) {
    return value;
  }

  return value.replace(/0+$/, '').replace(/\.$/, '');
}

function calculatePercentageAmount(baseAmountUnits, rateUnits) {
  if (
    typeof baseAmountUnits !== 'bigint' ||
    typeof rateUnits !== 'bigint' ||
    baseAmountUnits <= 0n ||
    rateUnits <= 0n
  ) {
    return null;
  }

  const numerator = baseAmountUnits * rateUnits;
  const denominator = 100n * PERCENTAGE_FACTOR;
  if (numerator % denominator !== 0n) {
    return null;
  }

  const amountUnits = numerator / denominator;
  return amountUnits > 0n ? amountUnits : null;
}

function decimal128String(value, formatter) {
  if (!value || typeof value.toString !== 'function') {
    throw new TypeError('A Decimal128 value is required.');
  }

  const decimal = value.toString();
  const units = formatter === formatMoney ? parseMoney(decimal) : parsePercentage(decimal);
  if (units === null) {
    throw new TypeError('The stored Decimal128 value is invalid.');
  }
  return formatter(units);
}

module.exports = {
  CURRENCY,
  MONEY_FACTOR,
  MONEY_SCALE,
  MAX_MONEY_INTEGER_DIGITS,
  MAX_PERCENTAGE_INTEGER_DIGITS,
  PERCENTAGE_FACTOR,
  PERCENTAGE_SCALE,
  calculatePercentageAmount,
  decimal128String,
  formatMoney,
  formatPercentage,
  parseMoney,
  parsePercentage,
};
