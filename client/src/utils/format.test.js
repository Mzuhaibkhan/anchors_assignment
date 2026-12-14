import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fmtTurfTime } from './format.js';

describe('fmtTurfTime', () => {
  it('formats a fixed UTC instant strictly in the turf timezone regardless of browser timezone', () => {
    const utcIso = '2026-12-20T12:30:00.000Z';
    const kolkata = fmtTurfTime(utcIso, 'Asia/Kolkata');
    const london = fmtTurfTime(utcIso, 'Europe/London');

    assert.match(kolkata.toLowerCase(), /6:00\s*pm/);
    assert.match(kolkata, /IST|GMT\+5:30/i);

    assert.match(london.toLowerCase(), /12:30\s*pm/);
    assert.match(london, /GMT|UTC/i);
  });
});
