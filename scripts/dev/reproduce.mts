// Re-run a student's saved self-check against the very rules it was checked
// with (DGS 2026-10-11, item 8: "stamp every result").
//
//   npm run reproduce -- <saved file .json>
//
// A file saved with "Save to a file" carries a stamp (src/ui/stamp.ts): the
// rules' fingerprint, the date the check ran against, the app build and every
// row's verdict as the page showed it. This script finds the commit of
// data/snapshot.json whose tabs give the same fingerprint, re-runs audit()
// with this checkout's code on that date, and lists every row whose verdict
// differs from the saved one. Nothing is sent anywhere; the file stays where
// it is. FERPA: a student's file holds their record — run it on your own Mac
// and keep the file out of the repository.
//
// Exit code: 0 when every row reads as saved, 1 when a row differs, 2 when the
// file or the rules could not be read. The rows the page stopped checking on
// 2026-12-19 (the steps after the coursework — dates it shows and does not
// check since then) are listed apart for a file saved before that day and are
// not a difference: a status then, a date or no row now.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { rulesFromCsvTexts, type CsvTexts } from '../../src/data/assemble.ts';
import { rulesFingerprint } from '../../src/data/fingerprint.ts';
import { appVersionLines, differenceLines } from './reproduce-version.mts';
import { ndDateOnly } from '../../src/data/rules-date.ts';
import { OPTIONAL_TABS, type OptionalTab, TAB_NAMES } from '../../src/data/types.ts';
import { audit } from '../../src/engine/audit.ts';
import { termLabel } from '../../src/engine/term.ts';
import { verdictsOf } from '../../src/engine/verdict.ts';
import { HANDBOOK_SOURCE } from '../../src/ui/handbook-text.ts';
import type { SavedStamp } from '../../src/ui/stamp.ts';
import { validateStudent, type Refusal } from '../../src/ui/state.ts';
import { simulatedPlan } from '../../src/ui/simulation.ts';

const path = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!path) {
  console.error('Usage: npm run reproduce -- <saved self-check file .json>');
  process.exit(2);
}

let raw: { savedAt?: string; stamp?: SavedStamp; simulation?: unknown; student?: unknown };
try {
  raw = JSON.parse(readFileSync(path, 'utf8'));
} catch (e) {
  console.error(`Cannot read ${path} as JSON: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(2);
}
const refusals: Refusal[] = [];
const student = validateStudent(raw, refusals);
for (const r of refusals) console.log(`Note: the page would refuse part of this file too — ${r.message}`);
const stamp = raw.stamp;
if (raw.simulation) console.log('This is a SIMULATION file: a planning copy, not the student’s record.');

const git = (...args: string[]): string => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();

/** Every committed snapshot, newest first, and the working tree's copy. */
type Snapshot = { where: string; syncedAt: string; csv: CsvTexts };
function snapshots(): Snapshot[] {
  const out: Snapshot[] = [];
  let shas: string[] = [];
  try {
    shas = git('log', '--format=%H', '--', 'data/snapshot.json').split('\n').filter(Boolean);
  } catch {
    console.log('Note: git is not available here — only this checkout’s data/snapshot.json is searched.');
  }
  for (const sha of shas) {
    try {
      const s = JSON.parse(git('show', `${sha}:data/snapshot.json`));
      out.push({ where: `the snapshot commit ${sha.slice(0, 7)}`, syncedAt: s.syncedAt, csv: s.csv });
    } catch {
      /* a commit that removed the file */
    }
  }
  // This checkout's copy, when no commit holds it yet (a sync run here, uncommitted).
  try {
    const s = JSON.parse(readFileSync('data/snapshot.json', 'utf8'));
    if (!out.some((o) => o.syncedAt === s.syncedAt)) out.unshift({ where: 'data/snapshot.json (this checkout, not committed yet)', syncedAt: s.syncedAt, csv: s.csv });
  } catch {
    /* no working copy */
  }
  return out;
}

/** The snapshot's tabs as the audit may have read them: all of them, or
 * without an optional tab that failed to load (the fingerprint leaves out a
 * tab the app could not read). */
function variants(csv: CsvTexts): { label: string; csv: CsvTexts }[] {
  const without = (missing: OptionalTab[]): CsvTexts => Object.fromEntries(Object.entries(csv).filter(([tab]) => !(missing as string[]).includes(tab))) as unknown as CsvTexts;
  // Every combination of the optional tabs it holds, the fewest missing first.
  const missing = OPTIONAL_TABS.filter((tab) => csv[tab] !== undefined)
    .reduce<OptionalTab[][]>((sets, tab) => [...sets, ...sets.map((set) => [...set, tab])], [[]])
    .sort((a, b) => a.length - b.length);
  return missing.map((tabs) => ({
    label: tabs.length === 0 ? 'every tab' : `without ${tabs.map((tab) => TAB_NAMES[tab]).join(' and ')} (${tabs.length === 1 ? 'it' : 'they'} failed to load for the student)`,
    csv: without(tabs),
  }));
}

const all = snapshots();
if (all.length === 0) {
  console.error('No data/snapshot.json found — run this from the repository folder.');
  process.exit(2);
}

let chosen: { snap: Snapshot; csv: CsvTexts; how: string } | undefined;
if (!stamp) {
  console.log('This file has no stamp (saved before 2026-10-11): re-running with the newest snapshot and the date it was saved.');
  chosen = { snap: all[0]!, csv: all[0]!.csv, how: 'newest snapshot (the file names no rules)' };
} else {
  const want = stamp.rules.fingerprint;
  const hits: { snap: Snapshot; csv: CsvTexts; label: string }[] = [];
  for (const snap of all) for (const v of variants(snap.csv)) if (rulesFingerprint(v.csv) === want) hits.push({ snap, csv: v.csv, label: v.label });
  if (hits.length > 0) {
    const h = hits[0]!;
    // The same content can come back (an edit undone): the newest copy is used, the others named.
    const others = hits.slice(1).map((x) => x.snap.where.replace(/^the snapshot /, ''));
    chosen = { snap: h.snap, csv: h.csv, how: `fingerprint ${want} matches ${h.snap.where} (synced ${h.snap.syncedAt}; ${h.label})${others.length > 0 ? ` — the same content is also in ${others.join(', ')}` : ''}` };
  } else {
    // Read live within hours of an edit the sync had not saved yet: the next
    // snapshot after the rules' date is the likeliest copy (and may differ).
    const after = stamp.rules.rulesDate?.at;
    const next = after ? [...all].reverse().find((s) => s.syncedAt > after) : undefined;
    const pick = next ?? all[0]!;
    chosen = {
      snap: pick,
      csv: pick.csv,
      how: `NO snapshot has fingerprint ${want} — the student read the live sheet after an edit the six-hourly sync had not saved yet, or the sheet changed again before it did. Using ${pick.where} (synced ${pick.syncedAt}), ${next ? 'the first snapshot after the rules’ date' : 'the newest snapshot'}; rows may differ for that reason alone`,
    };
  }
}

const rules = rulesFromCsvTexts(chosen.csv, { source: 'snapshot', syncedAt: chosen.snap.syncedAt });
const today = stamp?.auditDate ?? ndDateOnly(raw.savedAt ?? new Date().toISOString());
// The day the page counted from may be January 1 in the last days of December (DGS
// 2026-12-26); a date typed from a letter was read by the day the file was saved.
const calendarDay = raw.simulation || !raw.savedAt ? today : ndDateOnly(raw.savedAt);
// A simulation file's report left out the planned courses graded for a semester
// after the simulated one (red-team RT-311, DGS 2026-12-11, Q24 option 2a), and its
// stamp recorded that report: re-run the same copy.
const report = audit(raw.simulation ? simulatedPlan(student, today).student : student, rules, today, calendarDay);
const now = verdictsOf(report.requirements);

const head = (() => {
  try {
    return git('rev-parse', '--short=7', 'HEAD');
  } catch {
    return 'unknown';
  }
})();
console.log(`Rules: ${chosen.how}.`);
console.log(`Checked as of: ${today}${raw.savedAt ? ` (file saved ${raw.savedAt})` : ''}.`);
if (stamp) {
  // A build from before the 2026-12-04 history rewrite has no commit here
  // (red-team RT-245): say so instead of printing a command git cannot run.
  const versionGit = {
    resolves: (commit: string) => {
      try {
        git('cat-file', '-e', `${commit}^{commit}`);
        return true;
      } catch {
        return false;
      }
    },
    commitsOn: (date: string) => {
      // The stamp's date is the commit's own %cs, so match that, not a window in
      // this Mac's time zone (a window two days wide only narrows the log).
      const shift = (days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
      try {
        const out = git('log', '--first-parent', 'HEAD', `--since=${shift(-2)}`, `--until=${shift(2)}`, '--format=%h %cs %s');
        return out === '' ? [] : out.split('\n').filter((l) => l.split(' ')[1] === date);
      } catch {
        return [];
      }
    },
  };
  for (const line of appVersionLines(stamp.app, head, path, versionGit)) console.log(line);
  if (stamp.handbook.sha256 !== HANDBOOK_SOURCE.sha256) console.log(`Handbook: the student's page used the edition “${stamp.handbook.edition}”; this checkout has “${HANDBOOK_SOURCE.edition}”.`);
}
console.log('');
console.log(`${student.program === 'mscse' ? 'M.S. in CSE' : 'Ph.D.'}, entered ${termLabel(student.entryTerm)} — every row:`);
for (const r of report.requirements) console.log(`  ${r.id}: ${now[r.id]}`);

if (!stamp) process.exit(0);
// The rows the page stopped checking on 2026-12-19 are listed apart
// (reproduce-version.mts): a file saved before then is bound to show them.
const { lines, differs } = differenceLines(stamp.verdicts, now);
console.log('');
for (const line of lines) console.log(line);
if (differs) process.exitCode = 1;
