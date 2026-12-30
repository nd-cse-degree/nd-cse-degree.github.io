// Today's date AT NOTRE DAME (DGS request 2026-09-07): the zone conversion and
// the same-origin server clock behind it. No network — the fetch is injected.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ND_TIME_ZONE, dayHasChanged, deviceNow, notreDameDate, notreDameLabel, notreDameNow, serverInstant, zoneSupported, type ServerTime } from '../src/data/clock.ts';

/** The page's own server's answer (src/data/load.ts `siteAnswer`), with the Date
 * header a test asks for; it came at `atDeviceMs` by the device's clock. */
const answered = async (date: string | null, atDeviceMs = 0): Promise<ServerTime> => ({ date, atDeviceMs });
const offline = async (): Promise<ServerTime> => {
  throw new Error('offline');
};

describe('the date at Notre Dame', () => {
  it('reads the calendar in South Bend, not on the device', () => {
    assert.equal(zoneSupported(ND_TIME_ZONE), true, 'this runtime must know the zone');
    // 03:30 UTC on 8 September is still 7 September in Indiana (EDT, UTC-4).
    assert.equal(notreDameDate(new Date('2026-09-08T03:30:00Z')), '2026-09-07');
    // 05:30 UTC on 15 January is still 14 January (EST, UTC-5).
    assert.equal(notreDameDate(new Date('2026-01-15T04:30:00Z')), '2026-01-14');
    // Just after midnight in Indiana is already the new day.
    assert.equal(notreDameDate(new Date('2026-09-08T04:30:00Z')), '2026-09-08');
    // Indiana keeps US daylight saving: the same wall clock, two offsets.
    assert.equal(notreDameDate(new Date('2026-07-15T16:00:00Z')), '2026-07-15');
    assert.equal(notreDameDate(new Date('2026-12-15T16:00:00Z')), '2026-12-15');
  });

  it('a student abroad still gets Notre Dame’s semester', () => {
    // 09:00 on 2 January in Seoul is 19:00 on 1 January in Indiana — the term
    // the engine derives (termOfDate) must follow Notre Dame, not the student.
    const instant = new Date('2026-01-02T00:00:00Z'); // 09:00 KST, 19:00 EST on 1 Jan
    assert.equal(notreDameDate(instant), '2026-01-01');
    assert.equal(notreDameDate(instant, 'Asia/Seoul'), '2026-01-02', 'the device would have said otherwise');
  });

  it('spells the instant out for the loading card', () => {
    assert.match(notreDameLabel(new Date('2026-09-08T03:30:00Z')), /September 7, 2026/);
  });
});

describe('the same-origin server clock', () => {
  it('reads the Date header', async () => {
    const at = await serverInstant(answered('Mon, 07 Sep 2026 23:48:25 GMT', 1234));
    assert.equal(at?.instant.toISOString(), '2026-09-07T23:48:25.000Z');
    assert.equal(at?.atDeviceMs, 1234, 'and the device’s clock when the answer came');
  });

  // Red-team RT-223: GitHub Pages' CDN stamps Date when it hands the answer out, cached or not,
  // and Age counts the seconds since the edge fetched the file — so Date + Age ran up to ten
  // minutes fast (measured 2026-12-10: 7 min 42 s), and at 23:53 on 31 December the page took
  // tomorrow's date. The Date header alone is the instant: the loader hands over nothing else
  // (tests/load-retry.test.ts, “the page asks its own server once”).
  it('the Date header alone is the instant (the host stamps it at delivery, measured 2026-12-10)', async () => {
    const eve = await notreDameNow(answered('Fri, 01 Jan 2027 04:53:00 GMT'));
    assert.equal(eve.iso, '2026-12-31', '23:53 on 31 December at Notre Dame is still 31 December');
  });

  it('gives up quietly on a missing, unreadable or failed answer', async () => {
    assert.equal(await serverInstant(answered(null)), undefined);
    assert.equal(await serverInstant(answered('not a date')), undefined);
    assert.equal(await serverInstant(offline()), undefined);
  });

  it('does not wait past its time for a server that does not answer', async () => {
    assert.equal(await serverInstant(new Promise<ServerTime>(() => {}), 5), undefined);
  });
});

describe('which clock the page ends up using', () => {
  const device = new Date('2020-01-01T12:00:00Z'); // a badly wrong device clock

  it('prefers the server, and says so', async () => {
    const now = await notreDameNow(answered('Mon, 07 Sep 2026 23:48:25 GMT'), { deviceNow: device });
    assert.equal(now.source, 'server');
    assert.equal(now.iso, '2026-09-07', 'the wrong device clock is not used');
    assert.equal(now.zoneOk, true);
  });

  it('falls back to the device and says that instead', async () => {
    const now = await notreDameNow(answered(null), { deviceNow: device });
    assert.equal(now.source, 'device');
    assert.equal(now.iso, '2020-01-01', 'still read in Notre Dame’s zone (07:00 EST)');
  });

  it('deviceNow answers immediately, before any request', () => {
    const now = deviceNow(new Date('2026-09-08T03:30:00Z'));
    assert.deepEqual({ iso: now.iso, source: now.source }, { iso: '2026-09-07', source: 'device' });
  });
});

// Red-team RT-013: a tab left open past midnight kept yesterday's date. The
// page now asks whether Notre Dame's calendar has moved on since the date was
// settled — by the time elapsed on the device since then, added to the
// instant the date came from, so a device clock that is wrong by a day does
// not set it off before midnight, and does set it off after.
describe('has the day changed since the page settled its date?', () => {
  const hour = 3600_000;
  it('the server said 23:00 on May 31 (South Bend); the device is a day behind', async () => {
    const deviceAtLoad = new Date('2027-05-30T03:00:00Z');
    let deviceNowMs = deviceAtLoad.getTime();
    const held = await notreDameNow(answered('Tue, 01 Jun 2027 03:00:00 GMT', deviceNowMs), { deviceNow: deviceAtLoad });
    assert.equal(held.iso, '2027-05-31');
    deviceNowMs += 30 * 60_000; // 23:30 at Notre Dame
    assert.equal(dayHasChanged(held, deviceNowMs), false, 'the device calendar reads May 30 — still the same day at Notre Dame');
    deviceNowMs += 1 * hour; // 00:30 on June 1
    assert.equal(dayHasChanged(held, deviceNowMs), true, 'past midnight at Notre Dame');
  });
  it('the device clock was used: its own elapsed time decides', () => {
    const held = deviceNow(new Date('2027-06-01T03:30:00Z')); // 23:30 on May 31 at Notre Dame
    assert.equal(held.iso, '2027-05-31');
    assert.equal(dayHasChanged(held, new Date('2027-06-01T03:59:00Z').getTime()), false);
    assert.equal(dayHasChanged(held, new Date('2027-06-01T04:01:00Z').getTime()), true);
  });
  it('a device clock moved backward is not a new day', () => {
    const held = deviceNow(new Date('2027-06-01T15:00:00Z'));
    assert.equal(dayHasChanged(held, new Date('2027-05-30T15:00:00Z').getTime()), false);
  });
});
