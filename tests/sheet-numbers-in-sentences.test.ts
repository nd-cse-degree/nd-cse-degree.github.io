// A sentence reads the number its card reads (red-team RT-141). P4-data-5
// (DECISIONS 2026-10-12) made the card titles follow the Parameters tab; the
// notes, warnings, review requests and Your standing's sentences around them
// kept the handbook's number in the string, so after a Parameters edit — the
// whole change, MAINTENANCE §2 says — one card stated two requirements ("at
// least nine credits … — 9 of 12 credits complete"). The Graduate School's own
// numbers stay in code (README § A5b): the five years of Academic Code §5.5's
// forfeiture, and admission to candidacy's four consecutive semesters and
// eighth semester; a quoted handbook sentence is the handbook's own words
// (README § A5.6).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { courseCellLines } from '../src/engine/course-lines.ts';
import { coursesNeedingDgsReview } from '../src/engine/review.ts';
import type { CourseEntry, Student } from '../src/engine/types.ts';
import { candidacySemestersPhrase, candidacyShiftClause, timeLimitYearsWord } from '../src/ui/sheet-numbers.ts';
import { allScenarios, buildRules, type RulesPatch } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

/** Every number below is stricter than the handbook's, so the Graduate
 * School's floors (src/data/params.ts) leave each one as set. */
const TIGHT: Record<string, string> = {
  phd_nd_credits_min: '12',
  phd_residency_semesters: '5',
  phd_time_limit_years: '7',
  ms_time_limit_years: '4',
  qualifier_deadline_semesters: '5',
  candidacy_deadline_semester: '7',
  phd_regular_credits_min: '27',
  ms_regular_credits_min: '27',
  phd_noncse_6xxxx_credits_max: '6',
  ms_noncse_credits_max: '6',
  phd_transfer_window_years: '4',
  ms_transfer_window_years: '4',
};
const LITERAL = /\b(nine credits|nine-credit|four consecutive|four semesters|short of four|eight-year|eighth[- ]semester|eight years|five-year|five years|24 regular-course|toward the eight)\b/i;

/** A clause whose every citation is the Graduate School's (the Academic Code,
 * the DGS Handbook) states the Graduate School's number. */
function graduateSchoolOnly(clause: string): boolean {
  const cites = [...clause.matchAll(/§/g)].map((m) => clause.slice(Math.max(0, m.index - 22), m.index));
  return cites.length > 0 && cites.every((pre) => /(Academic Code|DGS Handbook)( Appendix)? ?$/.test(pre) || /Appendix A\.?\d*$/.test(pre));
}

/** The clauses of `text` that spell a handbook number the sheet sets. */
function offending(where: string, text: string): string[] {
  const out: string[] = [];
  for (const clause of text.replace(/“[^”]*”/g, '“…”').split(/;\s|\.\s|\s—\s|: /)) {
    const m = LITERAL.exec(clause);
    if (!m || graduateSchoolOnly(clause)) continue;
    // Academic Code §5.5's forfeiture after "five years or more" away.
    if (/five years or more/i.test(clause) && /five years/i.test(m[0])) continue;
    // The Graduate School's funding years: “fewer than eight years” (DGS
    // Handbook §4.1), cited in the clause before.
    if (/years of your Notre Dame MSCSE may count toward the eight$/.test(clause.trim())) continue;
    // Admission to candidacy keeps the Graduate School's four and eighth.
    if (where.startsWith('phd.candidacyAdmission') && /eighth|four consecutive/i.test(m[0])) continue;
    out.push(`${where}: ${clause.trim()}`);
  }
  return out;
}

describe('sentences follow the Parameters tab as the titles do (red-team RT-141)', () => {
  it('no scenario, under a tightened sheet, states the handbook’s number beside the sheet’s', () => {
    const found = new Set<string>();
    for (const sc of allScenarios()) {
      const patch = { ...(sc.rules.patch ?? {}), parameters: { ...(sc.rules.patch?.parameters ?? {}), ...TIGHT } } as RulesPatch;
      const rules = buildRules(patch);
      const r = audit(sc.student as Student, rules, sc.today);
      const texts: [string, string][] = [];
      for (const q of r.requirements) texts.push([q.id, q.detail], [q.id, q.title], [q.id, q.deadline?.label ?? '']);
      for (const w of r.warnings) texts.push(['warning', w]);
      for (const f of r.reviewFlags ?? []) texts.push(['review request', f]);
      for (const l of r.courseLines) texts.push(['course line', courseCellLines(l).map((x) => x.text).join(' ')]);
      for (const p of coursesNeedingDgsReview(sc.student as Student, rules, sc.today)) texts.push(['review request', `${p.reason} ${(p.ask?.decide ?? []).join(' | ')}`]);
      for (const [where, text] of texts) for (const o of offending(where, text)) found.add(`${o}  [${sc.name}]`);
    }
    assert.deepEqual([...found], []);
  });

  it('the qualifier card’s Notre Dame credits, the transfer window and the non-CSE allowance read the sheet', () => {
    const rules = buildRules({ parameters: { phd_nd_credits_min: '12' } });
    const s = phdStudent({ entryTerm: { season: 'fall', year: 2026 }, courses: [ndCourse('CSE 60641', { term: { season: 'fall', year: 2026 } })] });
    const q = audit(s, rules, '2026-12-10').requirements.find((x) => x.id === 'phd.qualifier')!;
    assert.match(q.detail, /§4\.2 also requires at least 12 credits of regular courses taken at Notre Dame before the examination — 3 of 12 credits complete/);

    // The record of tests/prior-programs-window.test.ts: the Notre Dame MSCSE
    // held, no MSCSE course to date its admission, a course outside the window.
    const ne = (courseId: string, term: Student['entryTerm']): CourseEntry => ({ courseId, credits: 4, term, grade: 'A', origin: 'transfer', institution: 'Northeastern University', degreeLevel: 'masters' });
    const windowRules = buildRules({
      parameters: { phd_transfer_window_years: '4' },
      external: [{ university: 'NORTHEASTERN UNIVERSITY', course_id: 'CS 5004', course_title: 'Object-Oriented Design', transferable_PhD: 'yes', transferable_MSCSE: 'yes', is_cse: 'yes', credit_system: 'semester' }],
    });
    const w = phdStudent({
      entryTerm: { season: 'fall', year: 2024 },
      bachelorsAwarded: { season: 'spring', year: 2013 },
      priorMs: 'completed',
      ndMasters: { term: { season: 'spring', year: 2023 } },
      background: { bachelors: 'elsewhere', graduate: 'nd-mscse', alsoElsewhere: true, finished: true },
      courses: [ne('CS 5004', { season: 'fall', year: 2019 }), ndCourse('CSE 60321', { term: { season: 'fall', year: 2024 } })],
    });
    const r = audit(w, windowRules, '2026-12-10');
    assert.match(r.courseLines.find((l) => l.courseId === 'CS 5004')!.text, /completed more than 4 years before your Ph\.D\. entry \(before Fall 2020\) — §5\.2’s four years count back from your admission to the Notre Dame MSCSE/);
    assert.match(r.requirements.find((x) => x.id === 'phd.transfer')!.detail, /More than four years before your Ph\.D\. entry — §5\.2 counts back/);
    const ask = coursesNeedingDgsReview(w, windowRules, '2026-12-10').find((p) => p.course.entry.courseId === 'CS 5004');
    assert.match(JSON.stringify(ask), /confirm this course falls within four years before my admission to the Notre Dame MSCSE \(§5\.2\) — it is more than four years before my Ph\.D\. entry/);
  });

  it('Your standing’s numbers: the handbook’s with today’s sheet, the sheet’s after an edit', () => {
    const today = buildRules();
    assert.equal(timeLimitYearsWord(today, 'phd'), 'eight');
    assert.equal(timeLimitYearsWord(today, 'mscse'), 'five');
    assert.equal(candidacySemestersPhrase(today), 'the eighth semester for the OCE and for admission to candidacy');
    assert.equal(
      candidacyShiftClause(today, 'before the end of', 'moves', { oce: 'the OCE', admission: 'admission to candidacy' }),
      'one before the end of your eighth semester of enrollment also moves the eighth-semester deadlines for the OCE and for admission to candidacy',
    );
    const edited = buildRules({ parameters: TIGHT });
    assert.equal(timeLimitYearsWord(edited, 'phd'), 'seven');
    assert.equal(timeLimitYearsWord(edited, 'mscse'), 'four');
    assert.equal(candidacySemestersPhrase(edited), 'the seventh semester for the OCE and the eighth for admission to candidacy');
    assert.equal(
      candidacyShiftClause(edited, 'before the end of', 'moves', { oce: 'the OCE', admission: 'admission to candidacy' }),
      'one before the end of your seventh semester of enrollment also moves the deadline for the OCE, and one before the end of your eighth the deadline for admission to candidacy',
    );
  });

  it('no page sentence spells the sheet’s numbers in the source (Your standing, the background questions, the advisor summary, the course-rules page)', () => {
    const literal = /eight-year|five-year|eighth-semester|eight years|four consecutive semesters|6-credit cap|nine-credit|counted back five years|eighth semester/;
    const found: string[] = [];
    for (const f of ['src/ui/app.ts', 'src/ui/background.ts', 'src/ui/advisor-summary.ts', 'src/ui/courses-page.ts']) {
      readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/^\s*(\/\/|\*|\/\*)/.test(line) || !literal.test(line)) return;
          // Academic Code §5.5's forfeiture after five years or more away.
          if (/five years or more|less than five years/.test(line) && !/eight-year|five-year|eighth/.test(line)) return;
          found.push(`${f}:${i + 1}`);
        });
    }
    assert.deepEqual(found, []);
  });
});
