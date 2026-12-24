// Who decides (DGS 2026-09-11): "the ADGS will make decisions in the approval
// chain of MSCSE students. Regardless of which requirements are being decided,
// ADGS decides them for MSCSE students, and DGS decides them for PhD students."
//
// The engine's wording was written with one decider in mind, so rather than
// thread a name through every sentence, the finished text is rewritten once
// at the boundary: every standalone "DGS" becomes "ADGS" for an MSCSE
// student. "ADGS" itself never matches (no word boundary before the D), and
// handbook quotes are never rewritten — the handbook says what it says.
import type { Program } from './types.ts';

/** The title of the person who decides for this degree. */
export function deciderTitle(program: Program): 'DGS' | 'ADGS' {
  return program === 'mscse' ? 'ADGS' : 'DGS';
}

/** Rewrite a student-facing sentence for the degree's decider.
 *
 * A reviewer the rules sheet named for one course (`adgs_approval` /
 * `dgs_approval`, 2026-09-12) arrives as a token and WINS over the program's
 * default: the sheet says who, per course. So the program-level rewrite is
 * applied only to the text BETWEEN tokens, and each token is then unwrapped
 * exactly as the sheet wrote it. Doing it the other way round silently
 * defeated the override (red-team 2026-09-13): the blanket `\bDGS\b` matches
 * INSIDE "{{DGS}}" — a brace is a word boundary — so a `dgs_approval` course
 * on the MSCSE tab became "{{ADGS}}" before the unwrap ever ran, and every
 * per-course reviewer collapsed to the program default. */
/** "DGS" meaning the decider — the word the MSCSE tab reads as "ADGS". Not
 * the Graduate School's document ("DGS Handbook", 2026-10-03), and not a
 * ruling the DGS made and dated ("DGS 2026-10-03", "DGS decision 2026-…"):
 * those were the DGS's own, and the MSCSE tab credited them to the ADGS
 * (policy review round 3, P3-text-engine-4; the page rewrite in
 * first-mention.ts and the guard in tests/mscse-no-qualifier.test.ts use it
 * too; scripts/e2e/drive-transcript.mjs keeps a copy of the pattern — change
 * both together). Build a /g copy for replacing. */
export const DECIDER_DGS = /\bDGS\b(?! Handbook| decision 20\d\d| 20\d\d-\d\d)/;
export const DECIDER_DGS_ALL = new RegExp(DECIDER_DGS.source, 'g');
export function decisionWording(program: Program, text: string): string {
  // The tokens and the word both contain "DGS": a text without it is returned
  // as it is. Most of a report's strings are such texts, and the whole report
  // passes through here on every change (efficiency, 2026-12-24).
  if (!text.includes('DGS')) return text;
  return text
    .split(/(\{\{A?DGS\}\})/g)
    .map((part, i) =>
      i % 2 === 1
        ? part.replace(/\{\{(A?DGS)\}\}/, '$1')
        : program === 'mscse'
          ? // "DGS Handbook" is the Graduate School's document's name, not
            // the decider (2026-10-03: it read "ADGS Handbook" on the MSCSE tab).
            part.replace(DECIDER_DGS_ALL, 'ADGS')
          : part,
    )
    .join('');
}

/** Does this Courses-tab value ask for a sign-off? */
export function needsCourseApproval(counts: string | undefined): boolean {
  return counts === 'dgs_approval' || counts === 'adgs_approval';
}

/** The reviewer a Courses-tab value names, as a token `decisionWording` unwraps
 * — so a `dgs_approval` course on the MSCSE tab still says DGS. */
export function approverToken(counts: string | undefined): string {
  return counts === 'adgs_approval' ? '{{ADGS}}' : '{{DGS}}';
}

/** The same, over any string-bearing value (detail parts nest).
 *
 * Runs for EVERY program, not just the MSCSE (red-team 2026-09-13): the
 * program gate belongs inside decisionWording, which applies the DGS→ADGS
 * rewrite only for an MSCSE student but must always unwrap the sheet's
 * per-course token. Returning early for a Ph.D. student left the requirement
 * rows carrying a literal, unresolved "{{DGS}}" — braces and all — on screen,
 * while courseLines/warnings/tracks (which call decisionWording directly) read
 * correctly. */
export function decisionWordingDeep<T>(program: Program, value: T): T {
  if (typeof value === 'string') return decisionWording(program, value) as T;
  if (Array.isArray(value)) return value.map((v) => decisionWordingDeep(program, v)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = k === 'citation' ? v : decisionWordingDeep(program, v);
    return out as T;
  }
  return value;
}
