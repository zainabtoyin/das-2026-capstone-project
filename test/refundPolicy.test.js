import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateRefund } from '../src/domain/refundPolicy.js';

const START = '2026-12-20T12:00:00Z';
const HOUR = 60 * 60 * 1000;
const hoursBefore = (h) => new Date(new Date(START).getTime() - h * HOUR);
const refund = (h, amountCents = 1_000_000) =>
  calculateRefund({ amountCents, startsAt: START, now: hoursBefore(h) });

test('refund policy boundaries', async (t) => {
  await t.test('exactly 7 days before: 100%', () => {
    assert.deepEqual(refund(168), { percent: 100, refundCents: 1_000_000 });
  });
  await t.test('6 days 23 hours before: 50%', () => {
    assert.deepEqual(refund(167), { percent: 50, refundCents: 500_000 });
  });
  await t.test('exactly 2 days before: 50%', () => {
    assert.deepEqual(refund(48), { percent: 50, refundCents: 500_000 });
  });
  await t.test('1 day 23 hours before: 0%', () => {
    assert.deepEqual(refund(47), { percent: 0, refundCents: 0 });
  });
  await t.test('rounds down to whole cents', () => {
    assert.equal(refund(100, 999).refundCents, 499);
  });
  await t.test('refuses once the event has started', () => {
    assert.throws(() => refund(0), { code: 'EVENT_STARTED' });
    assert.throws(() => refund(-1), { code: 'EVENT_STARTED' });
  });
});