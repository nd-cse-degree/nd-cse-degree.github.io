// DOM-free text helpers shared by the copied emails (advisor-summary.ts,
// grad-admin-request.ts) and the page (app.ts): HTML escaping for the
// text/html clipboard flavour, the two program names, a plural — and, since
// 2026-09-28 (DGS: "Use the same style as in the texts for Grad Admin to
// format the text summary copied for advisor"), the ONE style both emails
// use for a requirement's standing: a coloured badge (HTML) or a [WORD] tag
// (text), and a deadline line highlighted when it is this semester, next
// semester or past. Since 2026-12-23 (DGS: "did you match the visual style of
// those with the current one of app?") the HTML is drawn as the app draws its
// report: the navy panel, the headings over a gold line, a status mark at the
// head of every row, the pill at its end.
import type { CourseEntry, Program } from '../engine/types.ts';

/** Which imported external transcripts were marked UNOFFICIAL — bachelor's,
 * master's, prior Ph.D. — read from the rows the import flagged
 * (`fromUnofficialTranscript`), so removing a transcript's rows removes every
 * warning about it: "master’s", "bachelor’s and master’s"; undefined when no
 * row carries the flag. `one` says whether a single transcript is meant. */
export function unofficialTranscriptSlots(courses: readonly CourseEntry[]): { list: string; one: boolean } | undefined {
  const order: Array<'bachelors' | 'masters' | 'phd'> = ['bachelors', 'masters', 'phd'];
  const label = { bachelors: 'bachelor’s', masters: 'master’s', phd: 'prior Ph.D.' } as const;
  const slots = order.filter((level) => courses.some((c) => c.fromUnofficialTranscript === true && c.origin === 'transfer' && (c.degreeLevel ?? 'masters') === level));
  if (slots.length === 0) return undefined;
  const names = slots.map((s) => label[s]);
  return { list: names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`, one: slots.length === 1 };
}

/** The note the three generated emails carry when any imported external
 * transcript was marked UNOFFICIAL (DGS 2026-10-03, P1-transfer-eligibility-16),
 * worded for its reader (DGS 2026-10-16: "an unofficial transcript will not be
 * accepted for official processing. It will be accepted for informal review
 * only (by ADGS or DGS)"): the review request asks the DGS/ADGS for an
 * informal review; the Grad Admin request says the transfer credit waits for
 * the official transcript; the advisor summary says both. `decider` is the
 * DGS or the ADGS, by program. Empty when no row carries the flag. */
export function unofficialTranscriptNote(courses: readonly CourseEntry[], audience: 'review' | 'gradAdmin' | 'advisor', decider: 'DGS' | 'ADGS' = 'DGS'): string {
  const slots = unofficialTranscriptSlots(courses);
  if (slots === undefined) return '';
  const { list, one } = slots;
  // "May be a false alarm" (DGS 2026-12-05: keep the notes, "but say … that
  // this may be a false alarm"): the self-check reads it from the wording.
  const copy = one ? 'appears to be an unofficial copy' : 'appear to be unofficial copies';
  const what = `Note: the ${list} transcript${one ? '' : 's'} I imported into the self-check ${copy} — the self-check’s reading of ${one ? 'its' : 'their'} wording, which may be a false alarm`;
  const registrar = one ? 'the university’s registrar' : 'each university’s registrar';
  const ifSo = one ? 'If so, it is' : 'If so, they are';
  if (audience === 'review') return `${what}. ${ifSo} for your informal review — I understand ${one ? 'it' : 'they'} will not be accepted for official processing; ${registrar} will send the official transcript directly to the Graduate School.`;
  if (audience === 'gradAdmin') return `${what}. ${ifSo} not for official processing: the transfer credit from ${one ? 'it' : 'them'} can be processed only once ${registrar} has sent the official transcript directly to the Graduate School (§5.2).`;
  return `${what}. ${ifSo} accepted for the ${decider}’s informal review only, not for official processing, until ${registrar} sends the official transcript directly to the Graduate School (§5.2).`;
}

/** Escape a string for the HTML flavour of a copied message. */
export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** "M.S. in CSE" / "Ph.D." — the subject lines. */
export function programShort(program: Program): string {
  return program === 'mscse' ? 'M.S. in CSE' : 'Ph.D.';
}

/** "M.S. in CSE (Handbook §3)" / "Ph.D. (Handbook §4)" — the standing paragraph. */
export function programLabel(program: Program): string {
  return program === 'mscse' ? 'M.S. in CSE (Handbook §3)' : 'Ph.D. (Handbook §4)';
}

/** "1 course" / "3 courses" — a count and its noun, pluralised with -s. */
export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** The line every copied email opens with, for the student to complete in
 * their mail client (DGS 2026-09-28: "let students add name, netID, and
 * NDID"). The app stores none of these — FERPA — so the placeholder is the
 * whole of what the page knows. */
export const STUDENT_LINE = 'Student: [your name, netID and NDID]';
/** The same line in the HTML flavour: the placeholder emphasised so it is
 * seen before the message is sent. */
export function studentLineHtml(): string {
  return `<p>Student: <strong>[your name, netID and NDID]</strong></p>`;
}
/** The copy dialog's first step, shared by the three emails. */
export const FILL_IN_STEP = 'Fill in your name, netID and NDID on the "Student:" line.';
/** The heading of the numbered list of what THIS reader must do — the same
 * skeleton in all three emails (DGS 2026-09-28). */
export const ACTION_HEADING = 'Action requested';

/** How every request opens since DGS 2026-12-19 ("Make it easy for a new PhD
 * student who knows nothing about the degree requirements to understand why
 * they are sending these to DGS and Grad Admin. Explain what will happen with
 * these requests."): what is asked, why of this reader, and what happens
 * next — three short paragraphs in the student's own voice, above the
 * numbered actions. The staff facts that used to open the Grad Admin request
 * (program, GPA, where the rows came from) are below the line since then. */
export interface RequestOpening {
  ask: string;
  /** "Why I am asking" (the DGS decides) or "Why I am writing to you" (the
   * Grad Admin processes). */
  whyLabel: string;
  why: string;
  next: string;
}
export const NEXT_LABEL = 'What happens next';
export function openingText(o: RequestOpening): string {
  return `${o.ask}\n\n${o.whyLabel}: ${o.why}\n\n${NEXT_LABEL}: ${o.next}\n`;
}
export function openingHtml(o: RequestOpening): string {
  return `<p>${esc(o.ask)}</p><p><strong>${esc(o.whyLabel)}:</strong> ${esc(o.why)}</p><p><strong>${esc(NEXT_LABEL)}:</strong> ${esc(o.next)}</p>`;
}

/** Every request goes with ALL the student's transcripts (DGS 2026-12-19: "the
 * students must submit all transcripts (prior undergrad and/or grad
 * transcripts as well as the current ND transcript) for DGS/Grad Admin review
 * whether or not they have submitted these transcripts before") — superseding
 * the trim review's P-45 (2026-09-18), which asked the Grad Admin's reader for
 * them only while transfer credit was in the request. The email's own line;
 * the copy dialog's highlighted step is `attachAllTranscriptsStep`. */
export const ALL_TRANSCRIPTS_ATTACHED = 'Attached: all my transcripts (PDF) — my current Notre Dame transcript and every earlier one, undergraduate and graduate';
/** The dialog's highlighted step, in every request popup. `readers` names who
 * reads them with its verb — "the DGS reviews", "the Grad Admin and the DGS
 * review": the dialog sits outside the part of the page the MSCSE tab rewrites
 * to "ADGS", so the caller names the decider itself (red-team RT-144). */
export function attachAllTranscriptsStep(readers: string): string {
  return `Attach ALL your transcripts as PDFs — your current Notre Dame transcript and every earlier one, undergraduate and graduate — even if you have sent them before: ${readers} this request against them.`;
}
/** The official transcript is a separate errand (DGS 2026-10-04,
 * P1-page-text-ui-5): said after the attach step wherever a course from
 * another university is in the request. */
export const OFFICIAL_TRANSCRIPT_STEP = 'The official transcript is separate: each university’s registrar sends it directly to the Graduate School.';

/** The markers every copied request carries (DGS wording 2026-09-03 / 2026-09-06):
 * students reword only their own half; the tables below stay machine-readable.
 * Shared by the DGS review request (review-request.ts) and the Grad Admin's
 * requests (grad-admin-request.ts). Here, not beside the review
 * builder, since W3 (2026-10-22): when they sat in src/transcript/external.ts
 * the Grad Admin request's static import of them dragged the whole
 * transcript parser into every first load. */
export const EDITABLE_MARKER = '(You may edit anything above this line)';
export const DO_NOT_MODIFY_MARKER = '(DO NOT MODIFY ANYTHING BELOW THIS LINE)';
export const MARKER_DIVIDER = '-'.repeat(64);

/** The page's pill colours, named (DGS 2026-09-28: "green, amber, and gray";
 * red for a passed deadline and blue for a conditional row are the page's
 * own, and so is `hollow`, an outline without a fill for what cannot be
 * evaluated). `standingColor` in report.ts picks one per row. */
export type StandingColor = 'green' | 'amber' | 'grey' | 'red' | 'blue' | 'hollow';

// ---------- the app's look in a message (DGS 2026-12-23) ----------
//
// Inline styles and layout tables only: a mail program keeps no stylesheet,
// Gmail (Notre Dame's mail) drops an <svg>, and Outlook sizes nothing but a
// table's cells. So the marks are letters and bordered boxes, a credit bar is
// a table with two cells, and each piece still reads where a program leaves
// its shape out — the word beside it says what the mark says. No picture and
// no address of one: a message fetches nothing, and the University's mark
// stays off what a student sends (it could pass for a University record;
// DECISIONS 2026-12-22, as on paper and in the Print file).

/** The app's day colours (style-base.css :root), written out for a message;
 * tests/email-look.test.ts holds each to its token. */
export const LOOK = {
  navy: '#0c2340',
  gold: '#ae9142',
  ink: '#222a35',
  muted: '#55606f',
  line: '#d8dfe9',
  controlLine: '#7b8594',
  grey: '#6b7280',
  ok: '#10693f',
  bad: '#a81e14',
  info: '#1f4e8c',
  warnMark: '#bb7410',
  dueMark: '#cc5a14',
  dueBg: '#ffe3c9',
  dueInk: '#8a3a00',
  dueLine: '#e0863a',
  badBg: '#fbe9e7',
  alertInk: '#7a1f1f',
  neutralBg: '#f3f5f8',
  navyTint: '#eef2f8',
  link: '#1c4f8f',
  bandText: '#dfe7f2',
  bandSoft: '#c1cddd',
  bandGold: '#ddc278',
  panelOk: '#63cf92',
  panelWarn: '#f0a650',
  panelInfo: '#92b8ef',
  panelBad: '#f28b80',
} as const;
/** The app's two typefaces, by name where a device has them, then the face
 * every mail program has. */
const SANS = "'Libre Franklin',Arial,Helvetica,sans-serif";
const SERIF = "Lora,Georgia,'Times New Roman',serif";
const LAYOUT = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';

/** Inline styles — mail clients keep no stylesheet. The values are the
 * page's pills (style-app.css). */
export const BADGE_STYLE: Record<StandingColor, string> = {
  green: 'background:#e4f2ea;color:#10693f',
  amber: 'background:#fbeedd;color:#8e5108',
  grey: 'background:#eef0f3;color:#55606f',
  red: 'background:#fbe9e7;color:#a81e14',
  blue: 'background:#e7eef9;color:#1f4e8c',
  hollow: 'background:#ffffff;color:#55606f;border:1px solid #55606f',
};
const isNear = (alert: DeadlineAlert): boolean => alert === 'this' || alert === 'next';
/** The pill's look, with a deadline in this semester or the next as the page
 * has it (.pill.s-duesoon): "In progress" turns orange, "Conditionally met"
 * keeps its blue, both with the orange line around them; the outline of what
 * cannot be evaluated stays as it is. */
function badgeStyle(color: StandingColor, alert: DeadlineAlert): string {
  if (!isNear(alert) || color === 'hollow') return BADGE_STYLE[color];
  return `${color === 'amber' ? `background:${LOOK.dueBg};color:${LOOK.dueInk}` : BADGE_STYLE[color]};border:1px solid ${LOOK.dueLine}`;
}
const inkOf = (style: string): string => /(?:^|;)color:([^;]+)/.exec(style)![1]!;

/** The status word as a pill: "Met", "In progress", "Not started" … */
export function htmlBadge(word: string, color: StandingColor, alert?: DeadlineAlert): string {
  return `<span style="display:inline-block;padding:2px 10px;border-radius:99px;font-weight:bold;font-size:13px;line-height:1.4;${badgeStyle(color, alert)}">${esc(word)}</span>`;
}
/** The status word of a part of a requirement: its colour, no fill. The
 * filled pills count what the score counts, as in the app (.req-sub). */
function htmlWord(word: string, color: StandingColor, alert?: DeadlineAlert): string {
  return `<strong style="font-size:13px;color:${inkOf(badgeStyle(color, alert))}">${esc(word)}</strong>`;
}
/** An allowance's meter, "3 of 9 used": grey words, no pill — it is not a
 * verdict (DGS 2026-09-27; .allowance-meter). */
const htmlMeter = (word: string): string => `<span style="font-size:14px;color:${LOOK.muted}">${esc(word)}</span>`;

/** How near a deadline is: this semester, next semester, already past, or
 * (undefined) further off. */
export type DeadlineAlert = 'this' | 'next' | 'passed' | undefined;

/** The whole message in the app's text face, ink and size; the lines keep a
 * readable length in a wide window. The ground is set with the ink, so a mail
 * program's own dark page never stands behind dark words. */
export function htmlMessage(inner: string): string {
  return `<div style="font-family:${SANS};font-size:15px;line-height:1.5;color:${LOOK.ink};background:#ffffff;max-width:760px">${inner}</div>`;
}

/** The mark at the head of a row, as the app's (style-app.css .req::before):
 * a tick on green, a half disc while it is in progress, an exclamation mark on
 * red, three dots while it waits for someone, an empty ring for what has not
 * started or is only a meter, a dashed one for what cannot be evaluated. A
 * near deadline turns it orange, whatever it is. Smaller for a part. */
export function htmlMark(color: StandingColor, alert?: DeadlineAlert, part = false): string {
  const size = part ? 16 : 20;
  const level = part ? ';margin-top:2px' : ''; // level with its title, as the full-size one
  const disc = (fill: string, sign: string): string =>
    `<span style="display:inline-block;width:${size}px;height:${size}px;border-radius:50%;background:${fill};color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:${part ? 11 : 13}px;line-height:${size}px;font-weight:bold;text-align:center;vertical-align:top${level}">${sign}</span>`;
  const ring = (edge: string, line: 'solid' | 'dashed', half: boolean): string =>
    `<span style="display:inline-block;width:${size - 4}px;height:${size - 4}px;border:2px ${line} ${edge};border-radius:50%;overflow:hidden;font-size:0;line-height:0;text-align:left;vertical-align:top${level}">${half ? `<span style="display:inline-block;width:${size / 2 - 2}px;height:${size - 4}px;background:${edge}">&nbsp;</span>` : '&nbsp;'}</span>`;
  const near = isNear(alert);
  if (color === 'green') return disc(LOOK.ok, '&#10003;');
  if (color === 'red') return disc(LOOK.bad, '!');
  if (color === 'blue') return disc(near ? LOOK.dueMark : LOOK.info, '&middot;&middot;&middot;');
  if (near || color === 'amber') return ring(near ? LOOK.dueMark : LOOK.warnMark, 'solid', true);
  return color === 'hollow' ? ring(LOOK.grey, 'dashed', false) : ring(LOOK.controlLine, 'solid', false);
}
/** The date lines' mark, the app's small calendar: a sheet with a thick top. */
export const HTML_DATE_MARK = `<span style="display:inline-block;width:14px;height:10px;margin:2px 0 0 1px;border:2px solid ${LOOK.navy};border-top-width:5px;border-radius:2px;font-size:0;line-height:0;vertical-align:top">&nbsp;</span>`;

/** A chip under a row's title: a date, in the state's colour (.chip.deadline). */
function chip(inner: string, alert: DeadlineAlert): string {
  const style = alert === 'passed' ? `background:${LOOK.badBg};color:${LOOK.alertInk}` : alert ? `background:${LOOK.dueBg};color:${LOOK.dueInk}` : `background:${LOOK.neutralBg};color:${LOOK.ink}`;
  return `<span style="display:inline-block;padding:2px 8px;border-radius:6px;font-size:14px;${style}">${inner}</span>`;
}
/** The deadline line in HTML: orange for this or next semester, red for a
 * passed one, grey otherwise. */
export function htmlDeadline(text: string, alert: DeadlineAlert): string {
  const lead = alert === 'passed' ? 'Deadline passed:' : alert ? `Deadline ${alert} semester:` : 'Deadline:';
  return chip(`<strong>${lead}</strong> ${esc(text)}`, alert);
}

/** A heading over the app's gold line (.group-head); the section after its
 * dash is set small. The words are the heading's own. */
export function htmlHeading(heading: string): string {
  const m = /^(.*?)( — (?:[^—]*§[^—]*))$/.exec(heading);
  const [title, source] = m ? [m[1]!, m[2]!] : [heading, ''];
  return (
    // Printed from a mail program, a heading goes with its first row, and a row stays whole.
    `<p style="margin:26px 0 0;padding:0 0 6px;page-break-after:avoid;border-bottom:2px solid ${LOOK.gold};font-family:${SERIF};font-size:18px;line-height:1.35;font-weight:bold;color:${LOOK.navy}">${esc(title)}` +
    `${source ? `<span style="font-family:${SANS};font-size:13px;font-weight:normal;color:${LOOK.muted}">${esc(source)}</span>` : ''}</p>`
  );
}

/** One row of the list: the mark, the title and the status on its first line;
 * what belongs to it beneath, under the title and the full width of the row
 * (beside the pill it was a narrow column on a phone). A thin line closes it.
 * A part of a requirement stands one mark's width in, as in the app. */
function row(r: { mark: string; title: string; section: string; beneath: string[]; end: string; part?: boolean }): string {
  const under = `border-bottom:1px solid ${LOOK.line}`;
  const last = r.beneath.length === 0;
  const first = `padding:11px 0 ${last ? 11 : 0}px;vertical-align:top${last ? `;${under}` : ''}`;
  const indent = r.part ? '<td width="32" style="width:32px;font-size:0">&nbsp;</td>' : '';
  return (
    `<table ${LAYOUT} style="border-collapse:collapse;page-break-inside:avoid"><tr>${indent}` +
    `<td width="32" style="${first};width:32px;line-height:20px">${r.mark}</td>` +
    // inline-block, not nowrap: a section moves to the next line whole, and one
    // longer than a phone's column still wraps inside it.
    `<td style="${first}"${r.end ? '' : ' colspan="2"'}><strong style="font-size:16px;line-height:1.4">${esc(r.title)}</strong>${r.section ? ` <span style="display:inline-block;font-size:13px;color:${LOOK.muted}">(${esc(r.section)})</span>` : ''}</td>` +
    `${r.end ? `<td align="right" style="${first};padding-left:12px;white-space:nowrap;text-align:right">${r.end}</td>` : ''}</tr>` +
    `${last ? '' : `<tr>${indent}<td style="${under};font-size:0">&nbsp;</td><td colspan="2" style="padding:0 0 11px;${under}">${r.beneath.map((b) => `<div style="margin-top:4px">${b}</div>`).join('')}</td></tr>`}` +
    '</table>'
  );
}
/** A status longer than this goes under the title: at the row's end it would
 * leave the title no room on a phone. */
const PILL_AT_END = 18;

/** One requirement as a ROW of the app's list (2026-12-23; a tinted card with
 * a coloured edge from 2026-09-28, when the DGS found it "hard to see which
 * text is for which requirement"): the mark and the title on the first line,
 * its deadline and its explanation under the title, a line before the next.
 * `part`: one of the qualifier's components, which the score does not count
 * by itself; `meter`: an allowance, a meter and not a verdict. `inner` is
 * markup that belongs to the row (a request's table). */
export function htmlRequirementBlock(opts: { word: string; color: StandingColor; title: string; section: string; lines?: string[]; deadline?: { text: string; alert: DeadlineAlert }; part?: boolean; meter?: boolean; inner?: string }): string {
  const lines = (opts.lines ?? []).filter((l) => l !== '');
  const alert = opts.deadline?.alert;
  const status = opts.meter ? htmlMeter(opts.word) : opts.part ? htmlWord(opts.word, opts.color, alert) : htmlBadge(opts.word, opts.color, alert);
  const long = opts.word.length > PILL_AT_END;
  return row({
    mark: htmlMark(opts.color, alert, opts.part),
    title: opts.title,
    section: opts.section,
    beneath: [
      ...(long ? [status] : []),
      // The deadline right under the title (it is the alert), the explanation after it — the plain text's order.
      ...(opts.deadline ? [htmlDeadline(opts.deadline.text, alert)] : []),
      ...(lines.length > 0 ? [lines.map(esc).join('<br>')] : []),
      ...(opts.inner ? [opts.inner] : []),
    ],
    end: long ? '' : status,
    ...(opts.part ? { part: true } : {}),
  });
}
/** The parts of one requirement under its row, each with its own word at the
 * end, as the app's core-knowledge card has its three areas (DGS 2026-10-27). */
export function htmlParts(parts: { title: string; word: string; color: StandingColor; line: string }[]): string {
  const cell = `padding:7px 0 6px;border-top:1px solid ${LOOK.line};vertical-align:top`;
  return (
    `<table ${LAYOUT} style="border-collapse:collapse;margin-top:4px">` +
    parts
      .map(
        (p) =>
          `<tr><td style="${cell}"><strong>${esc(p.title)}</strong>${p.line ? `<br>${esc(p.line)}` : ''}</td>` +
          `<td align="right" style="${cell};padding-left:12px;white-space:nowrap;text-align:right">${htmlWord(p.word, p.color)}</td></tr>`,
      )
      .join('') +
    '</table>'
  );
}
/** A date the page shows and does not check (DGS 2026-12-19): the calendar,
 * the step, when it is due, and the line's plain facts. No pill. */
export function htmlDateBlock(opts: { title: string; section: string; due: string; lines?: string[] }): string {
  const lines = (opts.lines ?? []).filter((l) => l !== '');
  return row({ mark: HTML_DATE_MARK, title: opts.title, section: opts.section, beneath: [chip(esc(opts.due), undefined), ...(lines.length > 0 ? [lines.map(esc).join('<br>')] : [])], end: '' });
}

/** A count in the panel's headline, with the dot of its colour (.key-dot). */
export interface PanelCount {
  text: string;
  color?: StandingColor;
}
/** A credit bar: "Regular courses", 9 of 24. */
export interface PanelMeter {
  label: string;
  value: string;
  /** 0–1. */
  share: number;
  done: boolean;
}
const PANEL_DOT: Record<StandingColor, string> = { green: LOOK.panelOk, amber: LOOK.panelWarn, grey: LOOK.bandSoft, red: LOOK.panelBad, blue: LOOK.panelInfo, hollow: LOOK.bandSoft };
/** The app's navy panel under its gold line: the counts, a line or two, the
 * credit bars. The ground is on the cell twice (`bgcolor` for Outlook), so no
 * program shows its light words on white. The cell itself names NO text colour:
 * a browser's paste drops a style that repeats what surrounds it, so figures
 * white like their cell arrived without their own white, and Apple Mail, which
 * shows Gmail's messages in quirks mode, gives a nested table the page's black.
 * Every piece on the panel says its colour. */
export function htmlPanel(opts: { counts: PanelCount[]; lines?: string[]; meters?: PanelMeter[] }): string {
  // Each count moves to the next line whole, its separator staying behind it.
  // The margin keeps two apart where a paste drops the space between them (Safari).
  const counts = opts.counts
    .map((c, i) => `<span style="display:inline-block;margin-right:3px">${c.color ? `<span style="color:${PANEL_DOT[c.color]}">${c.color === 'hollow' ? '&#9675;' : '&#9679;'}</span>&nbsp;` : ''}${esc(c.text)}${i < opts.counts.length - 1 ? ' ·' : ''}</span>`)
    .join(' ');
  const bar = (m: PanelMeter): string => {
    const pct = Math.max(0, Math.min(100, Math.round(m.share * 100)));
    const fill = m.done ? LOOK.panelOk : LOOK.bandGold;
    const piece = (width: number, color: string): string => (width > 0 ? `<td width="${width}%" bgcolor="${color}" style="width:${width}%;height:7px;background:${color};font-size:0;line-height:7px">&nbsp;</td>` : '');
    return (
      `<table ${LAYOUT} style="border-collapse:collapse;margin-top:10px"><tr><td style="padding:0 0 3px;font-size:14px;color:${LOOK.bandSoft}">${esc(m.label)}</td>` +
      `<td align="right" style="padding:0 0 3px;font-size:14px;font-weight:bold;color:#ffffff;text-align:right">${esc(m.value)}</td></tr></table>` +
      `<table ${LAYOUT} style="border-collapse:collapse"><tr>${piece(pct, fill)}${piece(100 - pct, PANEL_TRACK)}</tr></table>`
    );
  };
  return (
    `<table ${LAYOUT} bgcolor="${LOOK.navy}" style="border-collapse:collapse;background:${LOOK.navy};margin:14px 0 18px"><tr>` +
    `<td bgcolor="${LOOK.navy}" style="background:${LOOK.navy};border-top:4px solid ${LOOK.gold};padding:16px 20px 18px">` +
    // In the text face: Georgia, a mail program's Lora, draws "0 of 8" with old-style figures.
    `<div style="font-size:19px;line-height:1.4;font-weight:bold;color:#ffffff">${counts}</div>` +
    `${(opts.lines ?? []).map((l) => `<div style="margin-top:6px;font-size:15px;color:${LOOK.bandText}">${esc(l)}</div>`).join('')}` +
    `${(opts.meters ?? []).map(bar).join('')}</td></tr></table>`
  );
}
/** An empty bar on the panel: the app's --band-track over --band, as one colour. */
const PANEL_TRACK = '#374c66';

/** What the reader is asked to do, set off as the app sets off its own first
 * step: a navy edge on a light ground. */
export function htmlCallout(title: string, inner: string): string {
  return (
    `<table ${LAYOUT} style="border-collapse:collapse;margin:0 0 6px"><tr><td bgcolor="${LOOK.navyTint}" style="background:${LOOK.navyTint};border-left:4px solid ${LOOK.navy};padding:10px 16px">` +
    `<strong style="color:${LOOK.navy}">${esc(title)}</strong>${inner}</td></tr></table>`
  );
}
/** A table of courses, as the app's: its headings over the gold line, a thin
 * line under each row, no box around the cells. `cells` are plain text. */
export function htmlDataTable(columns: string[], rows: string[][]): string {
  const cell = 'padding:7px 12px 7px 0;text-align:left;vertical-align:top;font-size:14px';
  return (
    `<table cellspacing="0" cellpadding="4" border="0" style="border-collapse:collapse;margin:8px 0 14px"><tr>${columns.map((h) => `<th align="left" style="${cell};color:${LOOK.navy};border-bottom:2px solid ${LOOK.gold}">${esc(h)}</th>`).join('')}</tr>` +
    rows.map((r) => `<tr>${r.map((c) => `<td style="${cell};border-bottom:1px solid ${LOOK.line}">${esc(c)}</td>`).join('')}</tr>`).join('') +
    '</table>'
  );
}
/** The notes after the sign-off, small. */
export function htmlSmallPrint(paragraphs: string[]): string {
  return paragraphs.map((p, i) => `<p style="margin:${i === 0 ? '18px' : '6px'} 0 0;${i === 0 ? `padding-top:10px;border-top:1px solid ${LOOK.line};` : ''}font-size:13px;color:${LOOK.muted}">${p}</p>`).join('');
}

/** The same block in plain text: the [WORD] tag and the title on one line,
 * every line that belongs to it indented beneath — the indentation is what
 * says "this is about that". `indent` is the title line's own indentation
 * (the advisor summary nests rows under section headings); the body sits
 * four spaces further in. */
export function textRequirementBlock(opts: { word: string; title: string; section: string; lines?: string[]; deadline?: { text: string; alert: DeadlineAlert } }, indent = ''): string {
  const body = indent + '    ';
  const lines = (opts.lines ?? []).filter((l) => l !== '');
  return (
    `${indent}[${opts.word.toUpperCase()}] ${opts.title}${opts.section ? ` (${opts.section})` : ''}` +
    (opts.deadline ? `\n${body}${textDeadline(opts.deadline.text, opts.deadline.alert)}` : '') +
    lines.map((l) => `\n${body}${l}`).join('')
  );
}

/** The deadline line in plain text: "!! DEADLINE NEXT SEMESTER: …",
 * "!! DEADLINE PASSED: …", or "Deadline: …" when it is further off. */
export function textDeadline(text: string, alert: DeadlineAlert): string {
  return alert === 'passed' ? `!! DEADLINE PASSED: ${text}` : alert ? `!! DEADLINE ${alert.toUpperCase()} SEMESTER: ${text}` : `Deadline: ${text}`;
}

/** A plain-text heading in capitals, its document names left as written
 * (policy review round 3, P3-emails-3 / P3-emails-8): "ACADEMIC CODE §6.2.9"
 * slipped past the label check and the copy read "ACADEMIC CODE CSE §6.2.9". */
export function upperHeading(heading: string): string {
  return heading.toUpperCase().replace(/ACADEMIC CODE/g, 'Academic Code').replace(/DGS HANDBOOK/g, 'DGS Handbook');
}

/** The record's title, or the course rules' when the record's is a cut-off
 * start of it — "Design/Analysis of" for "Design/Analysis of Algorithms" (DGS
 * 2026-10-30: two titles reached the DGS cut off). */
export function fullerTitle(own: string | undefined, rules: string | undefined): string | undefined {
  if (own === undefined || own.trim() === '') return rules ?? own;
  if (rules === undefined) return own;
  const a = own.trim().toLowerCase();
  const b = rules.trim().toLowerCase();
  return b.length > a.length && b.startsWith(a) ? rules.trim() : own;
}
