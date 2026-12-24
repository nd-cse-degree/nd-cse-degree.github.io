// The lasting notice that today's date came from this device. Every date a
// page shows is computed from one instant; the loading card says where that
// instant came from and is then wiped by the render, so a page built on a
// wrong device clock looked exactly like a correct one — on the course-rules
// page (review R-6, 2026-09-18) and on the self-check page, where the date
// decides the current semester and whether a deadline is past (red-team
// RT-024, 2026-12-10). Pure, so it can be tested; `clockBanner` in
// page-band.ts draws it.
import type { NotreDameNow } from '../data/clock.ts';
import { formatYmdLong } from './handbook.ts';

export interface ClockNotice {
  /** The bold lead. */
  lead: string;
  /** The rest of the notice. */
  text: string;
}

/** The notice, or undefined when the date is Notre Dame's own (the server
 * answered and the browser knows the zone). `isoDay` is the date the page is
 * reading as today; `wrongToo` says what a wrong date makes wrong on this
 * page, as a clause ending "… wrong too". */
export function clockNotice(today: Pick<NotreDameNow, 'source' | 'zoneOk'>, isoDay: string, wrongToo: string): ClockNotice | undefined {
  if (today.source !== 'device' && today.zoneOk) return undefined;
  const day = isoDay.slice(0, 10);
  const why = !today.zoneOk
    ? 'This browser does not know Notre Dame’s time zone, so this device’s own calendar was used. '
    : 'This site’s own server did not answer when the page asked what time it is, so this device’s clock was used. ';
  return {
    lead: 'Today’s date came from this device. ',
    text: `${why}The page is reading today as ${formatYmdLong(day) ?? day}. If that is wrong, ${wrongToo} — check the device’s date and reload.`,
  };
}
