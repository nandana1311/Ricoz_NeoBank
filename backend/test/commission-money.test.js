const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { test } = require('node:test');
const {
  calculatePercentageAmount,
  decimal128String,
  formatMoney,
  formatPercentage,
  parseMoney,
  parsePercentage,
} = require('../src/utils/commission-money');

test('parses INR amounts as exact paise and rejects numeric or excessive precision inputs', () => {
  assert.equal(parseMoney('9007199254740993.01'), 900719925474099301n);
  assert.equal(formatMoney(parseMoney('1000.2')), '1000.20');
  assert.equal(parseMoney(1000.2), null);
  assert.equal(parseMoney('1.001'), null);
  assert.equal(parseMoney('0.00'), null);
});

test('calculates percentage commissions with integer arithmetic only', () => {
  const amount = calculatePercentageAmount(
    parseMoney('250000.00'),
    parsePercentage('2.5'),
  );
  assert.equal(amount, parseMoney('6250.00'));
  assert.equal(formatPercentage(parsePercentage('2.5000')), '2.5');
  assert.equal(
    decimal128String(
      mongoose.Types.Decimal128.fromString('6250.00'),
      formatMoney,
    ),
    '6250.00',
  );
});

test('requires a percentage result to be exactly representable in paise', () => {
  assert.equal(
    calculatePercentageAmount(
      parseMoney('10.00'),
      parsePercentage('0.03'),
    ),
    null,
  );
});
