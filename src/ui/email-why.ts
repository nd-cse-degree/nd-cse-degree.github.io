// How the generated emails say WHY a requirement stands as it does: the
// engine's detail re-voiced for a message the student sends (the advisor
// summary and the requests to the Grad Admin), and the MSCSE time-limit
// clause both name beside the master's candidacy item.
//
// Moved verbatim out of advisor-summary.ts in the efficiency round
// (2026-10-26): the requests to the Grad Admin need these too, and nothing else
// of that file. advisor-summary.ts imports these back and re-exports `whyFor`
// and `msLimitPassedClause`, so existing imports of them keep working. Since
// 2026-12-24 the requests' emails load at their buttons' click as well
// (request-emails.ts), so this file is no longer in the first load.
import type { DetailPart, RequirementResult } from '../engine/types.ts';
// The page needs these three at every render (words.ts, 2026-12-24); given on for the messages' own files.
import { DONE_SEMINAR_RE, firstPerson } from './words.ts';
export { DONE_SEMINAR_RE, firstPerson, msLimitPassedClause } from './words.ts';

// ---------- re-voicing the engine's details ----------

/** The engine's detail, re-voiced for an email from the student to the
 * advisor: one "why" string of short sentences (each statement capitalized,
 * period-separated — the engine's own joining style); empty when nothing is
 * left to say (the deadline phrase then stands alone). `firstStatementOnly`
 * keeps just the leading statement; `factsOnly` leaves out every note — what
 * the card folds behind "Relevant Policies" (the Grad Admin request, DGS
 * 2026-10-28: "there are too many texts"). */
export function whyFor(r: RequirementResult, firstStatementOnly = false, factsOnly = false): string {
  // A page-only policy note stays on the card (2026-10-05).
  const parts = r.detailParts?.filter((p) => !(typeof p === 'object' && 'note' in p && (p.pageOnly || factsOnly)));
  const statements = (parts ? parts.map((p) => flatten(p, r)) : splitStatements(r.detail))
    .map((s) => withoutPageForm(s.trim()).replace(/\.$/, ''))
    .filter((s) => s.length > 0)
    .map(rewrite)
    .filter((s) => !dropsFromEmail(s, r))
    .map(firstPerson);
  const kept = firstStatementOnly ? statements.slice(0, 1) : statements;
  if (kept.length === 0) return '';
  return kept.map((s) => `${s.charAt(0).toUpperCase()}${s.slice(1)}.`).join(' ');
}

/** A detail part as one sentence. The §4.4.2 categories row lists "COURSE
 * title → Group" per course on the page; the advisor needs only which groups
 * are satisfied (DGS 2026-09-23: "Just need to say which categories are
 * satisfied. No bullet points needed."), so its items reduce to the distinct
 * group names. */
export function flatten(p: DetailPart, r?: RequirementResult): string {
  if (typeof p === 'string') return p;
  if ('warn' in p) return p.warn;
  // A note is explanation, folded on the page; a message that wants the facts
  // only (`factsOnly`: all of them since 2026-12-23) never gets here with one.
  if ('note' in p) return p.note;
  // A condition's mark is the page's (2026-10-06); its words carry the state.
  if ('check' in p) return p.check;
  if (r?.id === 'phd.qualifier.categories') {
    const groups = [...new Set(p.items.filter((i) => !/ — (?:in progress|that group is already covered)/.test(i)).map((i) => i.replace(/^.*→\s*/, '').replace(/\s*\(flexible course[^)]*\)/, '').trim()))];
    // No group covered: the lead alone ("… would complete it:." and "No
    // qualifying course yet:." before red-team RT-189, 2026-12-10).
    if (groups.length === 0) return p.lead;
    // In progress, the lead ends on the courses in progress: the names go
    // with the groups covered, not after "would complete it" (RT-189).
    const covered = /^(\d+ of \d+ groups covered \()(.*)$/.exec(p.lead);
    if (covered) return `${covered[1]}${groups.join(', ')}; ${covered[2]}`;
    return `${p.lead}: ${groups.join(', ')}`;
  }
  return `${p.lead}: ${p.items.join('; ')}`;
}

/** Split prose into statements at ". " before a capital or digit, sparing the
 * abbreviations the details use (M.S., Ph.D., e.g., i.e., vs., etc.). The
 * abbreviation test is written out rather than a lookbehind: Safari before
 * 16.4 cannot compile one, and this runs on every render of the audit page
 * (cross-browser review, 2026-10-10). */
export function splitStatements(detail: string): string[] {
  const out: string[] = [];
  const stop = /\.\s+(?=[A-Z0-9(“"])/g;
  let start = 0;
  for (let m = stop.exec(detail); m !== null; m = stop.exec(detail)) {
    if (ABBREVIATION_BEFORE.test(detail.slice(0, m.index))) {
      stop.lastIndex = m.index + 1;
      continue;
    }
    out.push(detail.slice(start, m.index));
    start = m.index + m[0].length;
  }
  out.push(detail.slice(start));
  return out;
}
const ABBREVIATION_BEFORE = /\b(?:M\.S|Ph\.D|e\.g|i\.e|vs|etc|No)$/;

/** The page's own form inside a statement — "…; enter the date under
 * Milestones once it is approved", "Enter your advisor under Milestones. A
 * student who …" — is no news to an email's reader (policy review round 3,
 * P3-emails-4): the instruction is cut and the fact kept. A statement that is
 * nothing but such an instruction is dropped by dropsFromEmail.
 *
 * The page's other sections count too (DGS 2026-12-04, "emails-6": "clear the
 * probation date under Your standing" reached the advisor as "… under My
 * standing"): a clause after ";" or " — " that names one is cut up to the next
 * clause or sentence, keeping a citation it ends with; an instruction that
 * leads into a fact with a colon ("Enter … under Your standing: only a medical
 * leave …") loses the instruction and keeps the fact. Milestones keeps its
 * rules of 2026-10-07, so every email that named it reads as before — except
 * that a cut which would leave only "Once my two readers are nominated" drops
 * the statement. Exported for the review items' reasons (advisor-summary.ts). */
const OTHER_SECTION = String.raw`under (?:Your standing|Coursework|Full-time terms|Special situations)\b`;
const PAGE_SECTION = String.raw`under (?:Milestones|Your standing|Coursework|Full-time terms|Special situations)\b`;
const STEP_INTO_FACT = new RegExp(String.raw`(^|[;—–]\s*|\.\s+)[^;:.—–]*\b${OTHER_SECTION}:\s+(.)`, 'g');
const STEP_CLAUSE = new RegExp(String.raw`\s*(?:;|\s[—–])\s*[^;—–]*?\b${OTHER_SECTION}[^;—–]*?(?=;|\s[—–]|\.\s+[A-Z]|\.?$)`, 'g');
// A page card, or the review request itself (red-team RT-187/188,
// 2026-12-10): "If you were in the 4+1, say so in the earlier-degrees
// questions in the Transcripts card", "… — send the review request so the DGS
// can enter it", "Send the review request from the Transcripts card". Steps
// for the student at the page: the email to the advisor, or the request
// itself, keeps the fact around them. A sentence, a clause, or the statement's
// lead; a citation the clause ends with stays — a § or a dated DGS decision,
// whose parentheses may hold a ";" of their own. IN_SENTENCE stays inside one
// sentence and takes a parenthesis whole.
const IN_SENTENCE = String.raw`(?:\([^()]*\)|(?!\.\s+[A-Z])[^;—–()])*?`;
const CARD_STEP = String.raw`\b(?:Transcripts card|[Ss]end the review request)\b`;
// …or a sentence another clause follows after a ";" ("… the DGS decides. If
// you were in the 4+1, say so in the earlier-degrees questions in the
// Transcripts card; the Graduate School’s 2026-09-22 answer …"): the sentence
// goes and the clause stays, joined to the one before (RT-187 follow-up,
// 2026-12-11 — a course both asked about read the step in its Why).
const CARD_SENTENCE = new RegExp(String.raw`\.\s+[A-Z]${IN_SENTENCE}${CARD_STEP}${IN_SENTENCE}(?=\.\s+[A-Z]|\.?$|;\s)`, 'g');
// A lead's list after a colon ends the clause too ("… approve these — send the
// review request: MATH 60610 …").
const CARD_CLAUSE = new RegExp(String.raw`\s*(?:;|\s[—–])\s*${IN_SENTENCE}${CARD_STEP}${IN_SENTENCE}(?=;|:\s|\s[—–]|\.\s+[A-Z]|\.?$)`, 'g');
const CARD_LEAD = new RegExp(String.raw`^${IN_SENTENCE}${CARD_STEP}${IN_SENTENCE}(?:\.\s+(?=[A-Z])|\.?$)`);
const keepCitation = (clause: string): string => {
  const cite = /\s(\([^()]*§[^()]*\))\.?$/.exec(clause);
  return cite ? ` ${cite[1]}` : '';
};
const keepCardCitation = (clause: string): string => {
  const cite = /\s(\([^()]*(?:§|\bDGS \d{4}-\d{2}-\d{2}\b)[^()]*\))\.?$/.exec(clause);
  return cite ? ` ${cite[1]}` : '';
};
export function withoutPageForm(statement: string): string {
  const cut = statement
    // The eighth-semester deadline's leave note (phd.ts): what is missing is
    // a fact the advisor needs, so it is said as one (W-CL681).
    .replace(
      /^Enter (.+?) under Your standing: only a medical leave (.*?), so until then (it is|they are) not counted here(\.?)$/,
      (_m, what: string, rule: string, verb: string, end: string) => `Not entered yet: ${what}. Only a medical leave ${rule}, so until then ${verb} not counted${end}`,
    )
    // A leading sentence that is only the instruction.
    .replace(/^(?:Enter|Answer)\b[^.]*\bunder Milestones\b[^.]*\.\s+(?=[A-Z])/, '')
    // A trailing clause.
    .replace(/[;,]\s*(?:then\s+|and\s+)?(?:enter|answer)\b[^;]*\bunder Milestones\b[^;]*$/i, '')
    // "Enter … under Your standing: <fact>" — the fact, capitalized after a
    // sentence's end as at the statement's start (whyFor capitalizes that).
    .replace(STEP_INTO_FACT, (_m, before: string, first: string) => `${before}${/\.\s+$/.test(before) ? first.toUpperCase() : first}`)
    // A clause; a citation it ends with stays on the sentence.
    .replace(STEP_CLAUSE, keepCitation)
    // A page card or the review request (RT-187/188): the sentence, the
    // clause, or the statement's lead.
    .replace(CARD_SENTENCE, (sentence) => (/\.$/.test(sentence) ? '.' : ''))
    .replace(CARD_CLAUSE, keepCardCitation)
    .replace(CARD_LEAD, '');
  // What is left of "Once …, answer under Milestones whether …" says nothing.
  return cut !== statement && /^(?:Once|When|After|Until|If)\b[^,;—–]*$/.test(cut) ? '' : cut;
}

/** Statements written for the student at the page that say nothing to the
 * advisor: how to record an approval, where a list lives on the site, what
 * to do next ("Talk to the DGS"), and an "Overdue —" statement whose fact
 * the deadline phrase already carries. */
function dropsFromEmail(statement: string, r: RequirementResult): boolean {
  if (/\bcheckbox(es)?\b|\battestation\b|\btick\b|course rules page|self-check page/i.test(statement)) return true;
  // A seminar already taken ("CSE 63801: done (Fall 2025)") is nothing the
  // advisor needs (DGS 2026-09-23); the ones still open stay.
  if (DONE_SEMINAR_RE.test(statement)) return true;
  if (/^(Talk to|Ask the DGS|Ask your advisor)\b/i.test(statement)) return true;
  // "Enter the date … under Milestones" is the page's own form (2026-10-04);
  // so is any statement still naming it once withoutPageForm has cut the
  // instruction from a fact (policy review round 3, P3-emails-4).
  if (new RegExp(PAGE_SECTION, 'i').test(statement)) return true;
  if (/^Overdue\b/i.test(statement) && r.deadline?.state === 'overdue') return true;
  return false;
}

/** Page instructions that carry a fact worth telling the advisor, restated
 * as the fact. Add a rule here when an engine detail gains a new "do this on
 * the page" sentence (they are listed in docs/CLAUDE-HANDOFF.md). */
const REWRITES: [RegExp, string][] = [
  // "tick the box" since the trim review (P-55, 2026-09-18); "attestation" kept
  // so an older fixture still re-voices.
  [/^Confirm your advisor approved your coursework \(([^)]*)\) and tick the (attestation|box).*$/i, 'Advisor approval of my coursework ($1) is not yet recorded'],
  [/^Enter your (?:graduate-level )?cumulative GPA\b.*$/i, 'Cumulative GPA not entered yet'],
  // The §4.4.2 retake advice is written for the student; the advisor needs the
  // course, the grade and the §, and the to-do list already says "Retake or
  // replace …" (trim review 2026-09-18, P-22).
  [/^(.+?) (?:is|are) below the ([A-Z][+-]?) floor — retake (?:it|them) or take another course \((§[\d.]+)\)$/i, 'below the $2 floor ($3): $1'],
];
function rewrite(statement: string): string {
  for (const [re, to] of REWRITES) if (re.test(statement)) return statement.replace(re, to);
  return statement;
}
