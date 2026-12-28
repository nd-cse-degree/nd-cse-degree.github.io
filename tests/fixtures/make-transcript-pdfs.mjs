// Generates the fixture PDFs used by the end-to-end transcript-upload test:
// a synthetic ND unofficial transcript, a non-ND one, an external (other
// university) one, and — since 2026-09-05 — a Banner-style TWO-COLUMN official
// transcript (banner-transcript.pdf) with positioned text runs, which exercises
// src/transcript/layout.ts column splitting through real pdfjs. Hand-built
// minimal PDFs — Helvetica text streams — so no PDF-writing dependency is needed.
// Regenerate with: node tests/fixtures/make-transcript-pdfs.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

function makePdf(lines) {
  const esc = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  let text = 'BT /F1 9 Tf 40 760 Td 12 TL\n';
  for (const line of lines) text += `(${esc(line)}) Tj T*\n`;
  text += 'ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

/** A text PDF that needs a password to open (red-team RT-118, 2026-12-11):
 * the Standard security handler with a user-password check no empty password
 * passes, so pdf.js refuses it with its PasswordException ("No password
 * given"), as it refuses a registrar's protected PDF. The content is never
 * decrypted, so it need not be encrypted. */
function makePasswordPdf(lines) {
  const esc = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  let text = 'BT /F1 9 Tf 40 760 Td 12 TL\n';
  for (const line of lines) text += `(${esc(line)}) Tj T*\n`;
  text += 'ET';
  const hex = (n, seed) => Array.from({ length: n }, (_, i) => ((i * 37 + seed) % 256).toString(16).padStart(2, '0')).join('');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    `<< /Filter /Standard /V 1 /R 2 /O <${hex(32, 11)}> /U <${hex(32, 101)}> /P -3904 >>`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Encrypt 6 0 R /ID [<${hex(16, 3)}> <${hex(16, 3)}>] >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

/** A PDF from positioned text runs: pages = [[{x, y, text, size?}, …], …].
 * Each run is its own Tj, so pdfjs reports it as one text item at (x, y) —
 * exactly how a registrar's Banner PDF comes out. A page may also be
 * `{ runs, width, height }` for another size — a landscape page (2026-10-14). */
function makePositionedPdf(pages) {
  const esc = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const kids = [];
  for (const page of pages) {
    const runs = Array.isArray(page) ? page : page.runs;
    const [width, height] = Array.isArray(page) ? [612, 792] : [page.width, page.height];
    let text = '';
    for (const r of runs) {
      // Optional rotation (degrees) and gray level — how watermarks are drawn.
      const th = ((r.angle ?? 0) * Math.PI) / 180;
      const matrix = r.angle ? [Math.cos(th), Math.sin(th), -Math.sin(th), Math.cos(th)].map((v) => v.toFixed(4)).join(' ') : '1 0 0 1';
      const color = r.gray !== undefined ? `${r.gray} g ` : '';
      text += `BT /F1 ${r.size ?? 8} Tf ${color}${matrix} ${r.x} ${r.y} Tm (${esc(r.text)}) Tj ET\n`;
    }
    const contentIndex = objects.length + 1; // 1-based object number of the stream
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentIndex + 1} 0 R >>`);
    objects.push(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
    kids.push(`${contentIndex} 0 R`);
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

// Banner two-column official transcript (invented institution, student and
// courses — every row, grade and total since 2026-12-04, when the course list
// that had come with the layout was replaced). Shape from a Banner registrar PDF: SUBJ / NO. / TITLE / CRED GRD / PTS
// in separate columns, "TRANSFER CREDIT ACCEPTED BY THE INSTITUTION" before
// "INSTITUTION CREDIT", term headers per column, decorative rules, a
// "CONTINUED ON NEXT COLUMN" banner, the student's nd.edu contact e-mail in
// the header (which must NOT make it a Notre Dame transcript), and the
// institution named only on the legend page.
function bannerPages() {
  const L = { subj: 33, num: 60, title: 95, cred: 215, grd: 240, pts: 276 };
  const R = { subj: 310, num: 337, title: 372, cred: 492, grd: 517, pts: 553 };
  const page1 = [];
  let yL = 760;
  let yR = 760;
  const left = (text, x = L.subj) => page1.push({ x, y: (yL -= 10), text });
  const right = (text, x = R.subj) => page1.push({ x, y: (yR -= 10), text });
  const row = (col, y, subj, num, title, cred, grd, pts) => {
    page1.push({ x: col.subj, y, text: subj }, { x: col.num, y, text: num }, { x: col.title, y, text: title }, { x: col.cred, y, text: cred }, { x: col.grd, y, text: grd });
    if (pts !== undefined) page1.push({ x: col.pts, y, text: pts });
  };
  const rowL = (...a) => row(L, (yL -= 10), ...a);
  const rowR = (...a) => row(R, (yR -= 10), ...a);
  page1.push({ x: 33, y: 775, text: 'SSN: ***-**-0000   CWID 00000000   Date of Birth: 01-JAN   Date Issued: 01-SEP-2026' });
  left('OFFI Official Transcript');
  left('Record of: Jane Q. Student');
  left('Issued To: Jane Q. Student');
  left('STUDENT@ND.EDU');
  left('Course Level: Graduate');
  left('Matriculated: Fall 2019');
  left('Program : Doctor of Philosophy');
  left('College : College of Science');
  left('Major : Computer Science');
  left('Degree Awarded Doctor of Philosophy 15-MAY-2024');
  yL -= 10;
  page1.push({ x: L.subj, y: yL, text: 'SUBJ' }, { x: L.num, y: yL, text: 'NO.' }, { x: L.title, y: yL, text: 'COURSE TITLE' }, { x: L.cred, y: yL, text: 'CRED GRD' }, { x: L.pts, y: yL, text: 'PTS R' });
  left('_____________________________________________________________');
  left('TRANSFER CREDIT ACCEPTED BY THE INSTITUTION:');
  left('.   Dept Prerequisite Waivers');
  rowL('CS', '402', 'Bridge Course in Computing', '0.00', 'TR');
  rowL('CS', '440', 'Programming Languages', '0.00', 'TR');
  left('Ehrs:   0.00 GPA-Hrs:   0.00 QPts:   0.00 GPA:   0.00');
  left('INSTITUTION CREDIT:');
  left('Fall 2019');
  left('College of Science');
  left('Computer Science');
  rowL('CS', '432', 'Algorithm Design Studio', '3.00', 'A', '12.00');
  rowL('CS', '538', 'Science of Data Models', '3.00', 'A-', '11.01');
  rowL('HUM', '610', 'Teaching Practicum', '0.00', 'S', '0.00');
  left('Ehrs:   6.00 GPA-Hrs: 6.00   QPts:   23.01 GPA:   3.84');
  left('Good Standing');
  left('Spring 2020');
  left('College of Science');
  left('Computer Science');
  rowL('CS', '534', 'Adv Algorithms & Complexity', '3.00', 'A-', '11.01');
  rowL('CS', '551', 'Distrib Operating Syst', '3.00', 'B+', '9.99');
  left('Ehrs:   6.00 GPA-Hrs: 6.00   QPts:   21.00 GPA:   3.50');
  left('Good Standing');
  left('******************** CONTINUED ON NEXT COLUMN *******************', 60);
  right('Institution Information continued:');
  right('Fall 2020');
  right('College of Science');
  right('Computer Science');
  rowR('CS', '554', 'Data-Intensive Computing', '3.00', 'A-', '11.01');
  rowR('CS', '598', 'Independent Study Topics', '3.00', 'A', '12.00');
  right('Ehrs:   6.00 GPA-Hrs: 6.00   QPts:   23.01 GPA:   3.84');
  right('Good Standing');
  right('Spring 2021');
  right('College of Science');
  right('Computer Science');
  rowR('CS', '596', 'Data & Privacy Engineering', '3.00', 'A-', '11.01');
  rowR('CS', '692', 'Doctoral Research Ph.D.', '4.00', 'S', '0.00');
  right('Ehrs:   7.00 GPA-Hrs: 3.00   QPts:   11.01 GPA:   3.67');
  right('Good Standing');
  right('Summer 2021');
  right('College of Science');
  right('Computer Science');
  rowR('INTR', '020', 'Industry Internship', '0.00', 'NG', '0.00');
  right('Ehrs:   0.00 GPA-Hrs: 0.00   QPts:   0.00 GPA:   0.00');
  right('Good Standing');
  right('********************** TRANSCRIPT TOTALS ***********************');
  // The terms above added up (2026-10-11, item 11): 6 + 6 + 6 + 7 + 0 = 25
  // earned hours, 21 GPA hours, 23.01 + 21 + 23.01 + 11.01 = 78.03 points, 3.72.
  right('TOTAL INSTITUTION   25.00   21.00   78.03   3.72');
  right('********************** END OF TRANSCRIPT ***********************');
  const page2 = [
    { x: 33, y: 760, text: 'Example Institute of Technology' },
    { x: 310, y: 760, text: 'This record is intended only for the specified' },
    { x: 33, y: 750, text: 'Office of the Registrar' },
    { x: 310, y: 750, text: 'recipient and may not be released to any third party.' },
    { x: 33, y: 740, text: 'Springfield, IL 60000' },
    { x: 33, y: 730, text: 'registrar@example.edu' },
    { x: 33, y: 710, text: 'HISTORY' },
    { x: 33, y: 700, text: 'Example Institute of Technology, also known as Example Tech, is a private, non-profit, Ph.D. granting research university founded in 1890.' },
    { x: 33, y: 690, text: 'UNIT OF CREDIT: All courses are taught in English and academic credit is recorded as semester hours, as defined by the standard Carnegie Unit.' },
  ];
  return [page1, page2];
}

// A COMBINED transcript (2026-09-05): the student's Notre Dame B.S. (two
// undergraduate terms, the degree awarded) precedes the Ph.D. terms — the
// entry term must be read as Fall 2026, the first graduate-level term.
// (2026-09-06: the B.S. is dated 2021, before the Purdue M.S. of the external fixture (2023–24),
// so the §5.2 graduate-status rule does not fire on those rows in the e2e run.)
const ND = [
  'University of Notre Dame',
  'Unofficial Academic Transcript',
  'This is not an official transcript.',
  'Name : Jane Q. Student',
  'Degrees Awarded',
  'Bachelor of Science',
  'Degree Date: May 16, 2021',
  '',
  // Graduate credit the Graduate School posted in Spring 2027 (Banner code
  // 202620), after the Fall 2026 entry, credit hours only (2026-10-05,
  // P3-import-1): counted as posted under Option 1; its core-sounding title
  // still asks the DGS for a §4.4.1 core area.
  'TRANSFER CREDIT ACCEPTED BY INSTITUTION',
  '202620: University of Michigan',
  'EECS 58200 GR Operating Systems 3.000',
  '',
  'INSTITUTION CREDIT',
  'Fall Semester 2020',
  'CSE 30321 UG Computer Architecture A 3.000 12.000',
  'MATH 10550 UG Calculus I A 4.000 16.000',
  'Spring Semester 2021',
  'CSE 20110 UG Discrete Mathematics B+ 3.000 9.999',
  'Fall Semester 2026',
  'CSE 60641 GR Graduate Operating Systems A 3.000 12.000',
  'CSE 63801 GR Research Seminar I S 1.000 0.000',
  'Spring Semester 2027',
  'CSE 60111 GR Complexity and Algorithms A- 3.000 11.001',
  'CSE 60321 GR Advanced Computer Architecture B+ 3.000 9.999',
  '',
  'TRANSCRIPT TOTALS (GRADUATE)',
  // Totals that agree with the rows (2026-10-11, item 11: the import checks
  // them): 10 institution hours + the 3 transferred = 13 earned; GPA hours 9
  // (the S row carries none), 12 + 11.001 + 9.999 = 33.000 points, 3.667.
  'Overall: 13.000 13.000 13.000 9.000 33.000 3.667',
  '',
  'COURSES IN PROGRESS',
  'Fall Semester 2027',
  'CSE 60876 GR Research Methods 3.000',
];

// An ND UNDERGRADUATE transcript on its own (2026-09-11): Notre Dame's 4+1
// issues two transcripts, one per career, so an MSCSE student's bachelor's
// record arrives by itself in the Previous Undergraduate row. It carries the
// three shapes that have to be told apart: coursework too low to count at all
// (MATH 10550, CSE 20110), 40000-level CSE courses that MAY count inside the
// allowance once the DGS approves, and a senior-year 60000-level course.
const ND_UNDERGRAD = [
  'University of Notre Dame',
  'Official Academic Transcript',
  'Name : Jane Q. Student',
  'Degrees Awarded',
  'Bachelor of Science',
  'Degree Date: May 17, 2026',
  '',
  'INSTITUTION CREDIT',
  'Fall Semester 2024',
  'MATH 10550 UG Calculus I A 4.000 16.000',
  'CSE 20110 UG Discrete Mathematics A 3.000 12.000',
  'Spring Semester 2025',
  'CSE 40113 UG Design/Analysis of Algorithms A 3.000 12.000',
  'Fall Semester 2025',
  'CSE 40166 UG Computer Graphics A- 3.000 11.001',
  'CSE 60641 UG Graduate Operating Systems A 3.000 12.000',
  '',
  'TRANSCRIPT TOTALS (UNDERGRADUATE)',
  // 16 hours, 16 + 12 + 12 + 11.001 + 12 = 63.001 points (item 11, 2026-10-11).
  'Overall: 16.000 16.000 16.000 16.000 63.001 3.938',
];

// The same undergraduate record STILL IN PROGRESS (DGS 2026-09-16): no degree
// awarded yet, a course without a grade — the Undergraduate slot refuses it.
const ND_UNDERGRAD_IN_PROGRESS = ND_UNDERGRAD.filter((l) => !/^(Degrees Awarded|Bachelor of Science|Degree Date: May 17, 2026)$/.test(l)).concat([
  '',
  'COURSES IN PROGRESS',
  'Spring Semester 2026',
  'CSE 40113 UG Design/Analysis of Algorithms 3.000',
]);

// A transcript whose rows do NOT add up to its own totals (2026-10-11, item
// 11): Fall 2023 prints 6 earned hours over the one 3-credit row the reader
// finds — a row went missing — so the preview names the term and both figures.
const TOTALS_MISMATCH = [
  'Example State University',
  'Office of the Registrar',
  'Official Transcript',
  'Student: Jane Q. Example',
  'Master of Science in Computer Science — Conferred: May 10, 2024',
  '',
  'Fall 2023',
  'CS 50100   Advanced Algorithms   3.00 A 12.00',
  'Ehrs:   6.00 GPA-Hrs: 6.00   QPts:   24.00 GPA:   4.00',
  'Spring 2024',
  'CS 50300   Operating Systems   3.00 A 12.00',
  'CS 50400   Distributed Systems   3.00 B 9.00',
  'Ehrs:   6.00 GPA-Hrs: 6.00   QPts:   21.00 GPA:   3.50',
  'TOTAL INSTITUTION   12.00   12.00   45.00   3.75',
];

// A text-layer record whose cells the reader cannot all fill (red-team
// RT-282, 2026-12-11): a mark no table covers (the university has none in the
// rules) and a row printed without credits. What the student fills in must
// stay a control across a re-render. Invented.
const UNREAD_CELLS = [
  'Sample Inlet University',
  'Office of the Registrar',
  'Official Transcript',
  'Student: Robin Q. Example',
  'Program: Master of Science, Computer Science',
  '',
  'Fall 2031',
  'INL 6100   Sample Compiler Passes   3.0   84.5',
  'INL 6200   Sample Cache Models   3.0   A',
  'INL 6300   Sample Query Plans   B+',
  '',
  'Cumulative GPA: 3.50',
  'This record is invented for the self-check’s tests; it names no real person or school.',
];

const OTHER = [
  'Purdue University',
  'Unofficial Academic Transcript',
  'Fall Semester 2026',
  'CS 50300 GR Operating Systems A 3.000 12.000',
];

// A system-generated transcript from ANOTHER university, for the external-
// transcripts flow (three-slot card). Multi-space gaps stand in for the column
// positions a real registrar PDF has (pdfToLines renders wide gaps the same way).
const EXTERNAL = [
  'Purdue University',
  'Office of the Registrar',
  'Official Transcript',
  'Student: John Q. Boilermaker',
  'Program: Master of Science, Computer Science',
  '',
  'Fall 2023',
  'CS 50300   Operating Systems                 3.0   A',
  'CS 59000   Special Topics in Systems         3.0   A-',
  '',
  'Spring 2024',
  'CS 58000   Algorithm Design                  3.0   B+',
  '',
  'Cumulative GPA: 3.83',
];

// A COMBINED B.S.+M.S. transcript from one university (2026-09-05, 4+1 /
// same-institution case): the bachelor's conferral line splits the rows into
// undergraduate (before it) and graduate (after it); the M.S. conferral makes
// the graduate rows a completed prior degree.
// A multi-campus system whose transcript prints only the system's name (DGS
// 2026-09-12): the logo naming the campus is an image. The preview must ask
// which campus before the courses are added.
const UC_SYSTEM = [
  'UNIVERSITY OF CALIFORNIA',
  'Office of the Registrar',
  'Official Transcript',
  'Student: Jane Q. Triton',
  'Program: Master of Science, Computer Science',
  '',
  'Fall Quarter 2023',
  'CSE 202   Algorithm Design and Analysis    4.0   A',
  '',
  'Winter Quarter 2024',
  'CSE 221   Operating Systems                4.0   A-',
  '',
  'Cumulative GPA: 3.85',
];

// A system that prints no campus, with grades between two of the app's letters
// and results that are no letter, two rows of them credit from elsewhere (DGS 2026-12-28). The marks are those of
// UW–Madison's public transcript key (https://kb.wisc.edu/registrar/102294);
// the student, the courses, the terms and the credits are invented.
const UW_SYSTEM = [
  'UNIVERSITY OF WISCONSIN',
  'Office of the Registrar',
  'Official Transcript',
  'Student: Jane Q. Example',
  'Program: Master of Science, Computer Science',
  '',
  'Fall 2023',
  'MATH 790       Borrowed Fractions              5.0   T',
  'PHYSICS 791    Pretend Pendulums               4.0   T',
  'COMP SCI 701   Imaginary Compilers             3.0   AB',
  'COMP SCI 702   Pretend Networks                3.0   BC',
  'COMP SCI 703   Sample Queues                   3.0   A',
  'COMP SCI 704   Made-Up Logic                   3.0   DR',
  '',
  'Spring 2024',
  'COMP SCI 705   Invented Graphs                 3.0   SD',
  'COMP SCI 706   Fictional Caches                3.0   UD',
  'COMP SCI 707   Unreal Proofs                   3.0   NW',
];

// A text-layer PDF from which no course line can be read (DGS 2026-09-16: such
// a file is offered OCR, like a scan).
const NO_LINES = [
  'Example State University',
  'Office of the Registrar',
  'Official Transcript',
  'Program: Master of Science, Computer Science',
  'Course listing continues on the attached page image.',
  // Enough text to count as a text layer (the parser treats under 200 characters as a scan).
  'This official transcript is issued by the Office of the Registrar and is valid only when it bears the registrar signature and the embossed seal of the university.',
  'The grading scale, credit definitions and academic standing codes are described in the legend printed on the reverse of this page.',
];

// A course outline, not a transcript (DGS 2026-10-10, answer 4a — the e2e leg
// added the same day): one course-like line, no university named, no GPA or
// totals. The upload says it does not look like a transcript and imports
// nothing. Invented course page in the shape of the McGill project's outline.
const OUTLINE = [
  '1/15/26, 10:30 AM   CSCI 250 Course Outline',
  'CSCI 250 Introduction to Computer Science',
  'Fall 2025',
  'CSCI 250   001 Introduction to Computer Science   3',
  'Prerequisite: CSCI 202. Bring your unofficial transcript to advising if you need a prerequisite waiver.',
  'Lectures meet twice a week; laboratory sections meet weekly in the computing laboratory, beginning in the second week of the term.',
  'Office hours, the reading list and the assignment schedule are posted on the course website before the first lecture.',
];

// A transcript that prints NO course numbers (CC15, DGS 2026-10-09; the e2e
// leg added 2026-10-10): a title column and no code column, as Nankai's and
// CHESICC's records print them. Each row is imported with an EMPTY, required
// course-id box; the row cannot be ticked, and Add adds nothing, until the
// student types an id. Invented institution and student.
const CODELESS = [
  'Example Normal University',
  'Graduate School Record of Graduate Coursework',
  'Name: Sample Student   Student No.: 000000000',
  'Program: Master of Engineering, Computer Science and Technology',
  'COURSE NAME   CREDIT   RESULT   COURSE TYPE',
  '2023-2024 Academic Year   First Semester',
  'Advanced Operating Systems   3   A   Degree Course',
  'Machine Learning   3   B+   Elective',
  '2023-2024 Academic Year   Second Semester',
  'Distributed Computing   3   A-   Degree Course',
  'TOTAL CREDITS: 9',
];

// 0-credit rows at Add (red-team RT-123, RT-124, 2026-12-11): a text-layer
// record that prints a 0.0-credit course (its credits locked as printed), and
// a code-less record with two 0-credit courses (named by their titles).
// Invented schools, student and courses.
const ZERO_PRINTED = [
  'Example Harbour Institute of Technology',
  'Office of the Registrar',
  'Official Transcript',
  'Student: Sample Student',
  'Program: Master of Science, Computer Science',
  '',
  'Fall 2023',
  'CS 50300   Operating Systems                 3.0   A',
  'CS 50400   Lighthouse Seminar                0.0   S',
  '',
  'Spring 2024',
  'CS 58000   Algorithm Design                  3.0   B+',
  '',
  'Cumulative GPA: 3.65',
];
const CODELESS_ZERO = [
  'Example Lakeside Normal University',
  'Graduate School Record of Graduate Coursework',
  'Name: Sample Student   Student No.: 000000000',
  'Program: Master of Engineering, Computer Science and Technology',
  'COURSE NAME   CREDIT   RESULT   COURSE TYPE',
  '2023-2024 Academic Year   First Semester',
  'Advanced Operating Systems   3   A   Degree Course',
  'Harbour Ethics Seminar   0   A   Degree Course',
  '2023-2024 Academic Year   Second Semester',
  'Distributed Computing   3   A-   Degree Course',
  'Tide Watch Colloquium   0   B+   Elective',
  'TOTAL CREDITS: 6',
];

const COMBINED = [
  'Purdue University',
  'Office of the Registrar',
  'Official Transcript',
  'Student: Jane Q. Boilermaker',
  'Bachelor of Science in Computer Science — Conferred: May 11, 2024',
  'Master of Science in Computer Science — Conferred: May 10, 2025',
  '',
  'Fall 2023',
  'CS 25100   Data Structures and Algorithms    4.0   A',
  'CS 30700   Software Engineering I            3.0   A-',
  '',
  'Spring 2024',
  'CS 35400   Operating Systems                 3.0   A',
  '',
  'Fall 2024',
  'CS 50300   Operating Systems                 3.0   A',
  'CS 58000   Algorithm Design                  3.0   B+',
  '',
  'Cumulative GPA: 3.80',
];

// A combined bachelor's + master's record that labels no row and dates no
// degree (red-team RT-289, 2026-12-11): in the Master's row the two-year rule
// guesses its levels — unless the student has set the bachelor's award term
// by hand, which then decides them. Invented content.
// An undergraduate transcript that dates a scholarship beside the degree's name, two years before its last
// course (DGS 2026-12-27): the reader takes the date for the award, so by the reading alone the later years
// are graduate courses.
const UNDERGRAD_SCHOLARSHIP = [
  'Sample Lakeside University',
  'Office of the Registrar',
  'Official Transcript',
  'Student: Alex R. Example',
  'Program: Bachelor of Science in Computer Science',
  'Merit Scholarship awarded 05/15/2021',
  '',
  'Fall 2019',
  'CS 1010    Programming One                   3.0   A',
  '',
  'Spring 2020',
  'CS 1020    Programming Two                   3.0   A-',
  '',
  'Fall 2020',
  'CS 2010    Discrete Structures               3.0   B+',
  '',
  'Spring 2021',
  'CS 2040    Design and Analysis of Algorithms 3.0   A',
  '',
  'Fall 2021',
  'CS 3010    Operating Systems                 3.0   A',
  '',
  'Spring 2022',
  'CS 3050    Computer Networks                 3.0   A-',
  '',
  'Fall 2022',
  'CS 4010    Computer Architecture             3.0   A',
  '',
  'Spring 2023',
  'CS 4100    Senior Project                    3.0   A',
  '',
  'End of Transcript',
];

// The one transcript of a 4+1 (DGS 2026-12-27): five years, no level on any row,
// a scholarship's date beside the degrees' names, a graduate course taken as a
// senior, and a fifth year with graduate, shared and undergraduate numbers.
const FOUR_PLUS_ONE = [
  'Sample Lakeside University',
  'Office of the Registrar',
  'Official Transcript',
  'Student: Alex R. Example',
  'Program: Bachelor of Science and Master of Science in Computer Science',
  'Merit Scholarship awarded 05/15/2021',
  '',
  'Fall 2019',
  'CS 1010    Programming One                   3.0   A',
  '',
  'Spring 2020',
  'CS 1020    Programming Two                   3.0   A-',
  '',
  'Fall 2020',
  'CS 2010    Discrete Structures               3.0   B+',
  '',
  'Spring 2021',
  'CS 2040    Design and Analysis of Algorithms 3.0   A',
  '',
  'Fall 2021',
  'CS 3010    Operating Systems                 3.0   A',
  '',
  'Spring 2022',
  'CS 3050    Computer Networks                 3.0   A-',
  '',
  'Fall 2022',
  'CS 4010    Computer Architecture             3.0   A',
  '',
  'Spring 2023',
  'CS 4100    Senior Project                    3.0   A',
  'CS 6100    Advanced Algorithms               3.0   A-',
  '',
  'Fall 2023',
  'CS 6200    Machine Learning                  3.0   A',
  'CS 5300    Database Systems                  3.0   B+',
  '',
  'Spring 2024',
  'CS 6400    Distributed Systems               3.0   A',
  'CS 4500    Computer Graphics                 3.0   A-',
  '',
  'End of Transcript',
];

const COMBINED_UNLABELLED = [
  'Sample Harbor University',
  'Office of the Registrar',
  'Official Transcript',
  'Student: Alex R. Example',
  'Bachelor of Science in Computer Science',
  'Master of Science in Computer Science',
  '',
  'Fall 2020',
  'CS 30100   Operating Systems                 3.0   A',
  '',
  'Spring 2021',
  'CS 30400   Design and Analysis of Algorithms 3.0   A-',
  '',
  'Fall 2021',
  'CS 61000   Compilers                         3.0   A',
  'CS 61100   Computer Networks                 3.0   B+',
  '',
  'Spring 2022',
  'CS 62000   Machine Learning                  3.0   A',
  '',
  'Fall 2022',
  'CS 63000   Distributed Systems               3.0   A-',
  '',
  'Spring 2023',
  'CS 64000   Computer Vision                   3.0   A',
  '',
  'Fall 2023',
  'CS 65000   Database Systems                  3.0   B+',
  '',
  'Spring 2024',
  'CS 66000   Information Retrieval             3.0   A',
  '',
  'Cumulative GPA: 3.80',
];

// insideND's unofficial-transcript layout (2026-10-08, Option 1): each term
// opens with "Term: …", its College / Major table, then the course rows with a
// Level column, and closes with "Term Totals (Undergraduate | Graduate)"; the
// TRANSCRIPT TOTALS block prints one line per level. No degree is printed.
// Invented content in the shape of the DGS's redacted copies: a Notre Dame
// bachelor's whose last undergraduate major is Computer Engineering, then CSE
// graduate terms — the earlier-degrees question reads "Notre Dame — CSE".
const insideNdTerm = (term, level, college, major, rows) => {
  // The term's own totals, added up from its rows (2026-10-11, item 11: the
  // import checks the hours it read against them; a constant line here made
  // every term disagree).
  const cells = rows.map((r) => r.split(/ {3,}/));
  const hours = cells.reduce((n, c) => n + Number(c[c.length - 2]), 0);
  const points = cells.reduce((n, c) => n + Number(c[c.length - 1]), 0);
  const f = (n) => n.toFixed(3);
  return [
    `Term: ${term}`,
    'College   Major   Academic Standing',
    `${college}   ${major}   Good Standing`,
    'Subject   Course   Campus   Level   Title   Grade   Credit Hours   Quality Points   R',
    ...rows,
    `Term Totals (${level})   Attempt Hours   Passed Hours   Earned Hours   GPA Hours   Quality Points   GPA`,
    `Current Term   ${f(hours)}   ${f(hours)}   ${f(hours)}   ${f(hours)}   ${f(points)}   ${(points / hours).toFixed(2)}`,
  ];
};
const ND_INSIDEND = [
  'University of Notre Dame',
  'Unofficial Academic Transcript',
  'INSTITUTION CREDIT',
  ...insideNdTerm('Fall Semester 2021', 'Undergraduate', 'First Year of Studies', 'Computer Science', ['MATH 10550   Main   UG   Calculus I   A   4.000   16.000']),
  ...insideNdTerm('Spring Semester 2025', 'Undergraduate', 'College of Engineering', 'Computer Engineering', ['CSE 40113   Main   UG   Design/Analysis of Algorithms   A   3.000   12.000']),
  ...insideNdTerm('Fall Semester 2025', 'Graduate', 'College of Engineering', 'Computer Science & Engineering', ['CSE 60111   Main   GR   Complexity and Algorithms   A   3.000   12.000']),
  ...insideNdTerm('Spring Semester 2026', 'Graduate', 'College of Engineering', 'Computer Science & Engineering', ['CSE 60641   Main   GR   Graduate Operating Systems   A   3.000   12.000']),
  'TRANSCRIPT TOTALS',
  'Transcript Totals   Attempt Hours   Passed Hours   Earned Hours   GPA Hours   Quality Points   GPA',
  '( Graduate )',
  'Overall   6.000   6.000   6.000   6.000   24.000   4.00',
  '( Undergraduate )',
  'Overall   7.000   7.000   7.000   7.000   28.000   4.00',
  'COURSE(S) IN PROGRESS',
  'Term: Fall Semester 2026',
  'College   Major',
  'College of Engineering   Computer Science & Engineering',
  'CSE 60876   Main   GR   Research Methods   3.000',
];

writeFileSync(join(here, 'nd-transcript.pdf'), makePdf(ND));
// The same record as an OFFICIAL transcript (DGS 2026-09-15: a previous-degree
// slot refuses anything marked unofficial), for the ND-in-a-previous-slot flow.
writeFileSync(join(here, 'nd-official-transcript.pdf'), makePdf(ND.map((l) => (l === 'Unofficial Academic Transcript' ? 'Official Academic Transcript' : l)).filter((l) => l !== 'This is not an official transcript.')));
writeFileSync(join(here, 'nd-undergrad-transcript.pdf'), makePdf(ND_UNDERGRAD));
writeFileSync(join(here, 'nd-undergrad-in-progress-transcript.pdf'), makePdf(ND_UNDERGRAD_IN_PROGRESS));
writeFileSync(join(here, 'combined-transcript.pdf'), makePdf(COMBINED));
writeFileSync(join(here, 'combined-unlabelled-transcript.pdf'), makePdf(COMBINED_UNLABELLED));
writeFileSync(join(here, 'undergrad-scholarship-transcript.pdf'), makePdf(UNDERGRAD_SCHOLARSHIP));
writeFileSync(join(here, 'four-plus-one-transcript.pdf'), makePdf(FOUR_PLUS_ONE));
// A transcript that needs a password to open (red-team RT-118): the invented
// external transcript's lines, locked.
writeFileSync(join(here, 'password-transcript.pdf'), makePasswordPdf(EXTERNAL));
// Each cell at its column's x, as insideND draws the tables (a single text
// stream would close the gaps the College / Major split relies on).
const insideNdColumns = (cells) =>
  cells.length === 9 ? [40, 75, 110, 145, 175, 330, 360, 410, 470] // the course table's header
  : cells.length === 7 && /^[A-Z]{2,5} \d{5}$/.test(cells[0]) ? [40, 110, 145, 175, 330, 360, 410] // a course row
  : cells.length === 7 ? [40, 170, 230, 290, 350, 400, 470] // a totals row
  : cells.length === 5 ? [40, 110, 145, 175, 360] // a course in progress
  : [40, 200, 400]; // College / Major (/ Academic Standing), or a single line
writeFileSync(join(here, 'nd-insidend-transcript.pdf'), makePositionedPdf([
  ND_INSIDEND.flatMap((line, i) => {
    const cells = line.split(/ {3,}/);
    const xs = insideNdColumns(cells);
    return cells.map((text, c) => ({ x: xs[c], y: 760 - 11 * i, text, size: 7 }));
  }),
]));
// insideND with a title too long for its column (DGS 2026-10-30): the title
// wraps onto a second line of its cell. Page 1 prints the row's other cells on
// the title's first line, as insideND does; page 2 centres them against the
// two title lines, as a browser's default table layout would — the title's
// first line then sits ABOVE its row. Invented content.
const wrappedPage = (centred, term) => {
  const runs = [];
  let y = 760;
  const line = (cells) => {
    const xs = insideNdColumns(cells);
    cells.forEach((text, c) => runs.push({ x: xs[c], y, text, size: 7 }));
    y -= 11;
  };
  const row = (id, title1, title2, grade, hours, points) => {
    const xs = [40, 110, 145, 175, 330, 360, 410];
    const other = title2 && centred ? y - 4 : y;
    [[0, id], [1, 'Main'], [2, 'UG'], [4, grade], [5, hours], [6, points]].forEach(([c, text]) => runs.push({ x: xs[c], y: other, text, size: 7 }));
    runs.push({ x: xs[3], y, text: title1, size: 7 });
    if (title2) runs.push({ x: xs[3], y: y - 8, text: title2, size: 7 });
    y -= title2 ? 19 : 11;
  };
  ['University of Notre Dame', 'Unofficial Academic Transcript', 'INSTITUTION CREDIT', `Term: ${term}`].forEach((l) => line([l]));
  line(['College', 'Major', 'Academic Standing']);
  line(['College of Engineering', 'Computer Science & Engineering', 'Good Standing']);
  line(['Subject', 'Course', 'Campus', 'Level', 'Title', 'Grade', 'Credit Hours', 'Quality Points', 'R']);
  row('CSE 30246', 'Database Concepts', undefined, 'A', '3.000', '12.000');
  row('CSE 40243', 'Compilers and Language', 'Design', 'A-', '3.000', '11.001');
  row('CSE 40113', 'Design/Analysis of', 'Algorithms', 'B+', '3.000', '9.999');
  line(['Term Totals (Undergraduate)', 'Attempt Hours', 'Passed Hours', 'Earned Hours', 'GPA Hours', 'Quality Points', 'GPA']);
  line(['Current Term', '9.000', '9.000', '9.000', '9.000', '33.000', '3.67']);
  return runs;
};
writeFileSync(join(here, 'nd-insidend-wrapped-titles.pdf'), makePositionedPdf([wrappedPage(false, 'Fall Semester 2023'), wrappedPage(true, 'Spring Semester 2024')]));
writeFileSync(join(here, 'other-transcript.pdf'), makePdf(OTHER));
writeFileSync(join(here, 'totals-mismatch-transcript.pdf'), makePdf(TOTALS_MISMATCH));
writeFileSync(join(here, 'unread-cells-transcript.pdf'), makePdf(UNREAD_CELLS));
writeFileSync(join(here, 'external-transcript.pdf'), makePdf(EXTERNAL));
// An external transcript marked UNOFFICIAL (DGS 2026-10-16): accepted for
// checking, simulating and the DGS's informal review, never for official
// processing — invented school and courses, so it never meets the Purdue rows.
writeFileSync(
  join(here, 'external-unofficial-transcript.pdf'),
  makePdf([
    'Example State University',
    'Office of the Registrar',
    'Unofficial Transcript',
    'Student: Jo Q. Example',
    'Program: Doctor of Philosophy, Computer Science',
    '',
    'Fall 2022',
    'CS 70100   Advanced Topics in Systems        3.0   A',
    'CS 70200   Research Methods                  3.0   A-',
    '',
    'Cumulative GPA: 3.85',
  ]),
);
writeFileSync(join(here, 'uc-system-transcript.pdf'), makePdf(UC_SYSTEM));
writeFileSync(join(here, 'uw-system-transcript.pdf'), makePdf(UW_SYSTEM));
writeFileSync(join(here, 'no-lines-transcript.pdf'), makePdf(NO_LINES));
writeFileSync(join(here, 'course-outline.pdf'), makePdf(OUTLINE));
// Each cell at its column's x (a single text stream closes the gaps the
// header's cells are lined up by): title, credit, result, course type.
writeFileSync(join(here, 'codeless-transcript.pdf'), makePositionedPdf([
  CODELESS.flatMap((line, i) => {
    const cells = line.split(/ {3,}/);
    const xs = cells.length === 4 ? [40, 260, 320, 380] : cells.length === 2 ? [40, 260] : [40];
    return cells.map((text, c) => ({ x: xs[c], y: 750 - 14 * i, text, size: 9 }));
  }),
]));
writeFileSync(join(here, 'zero-printed-transcript.pdf'), makePdf(ZERO_PRINTED));
writeFileSync(join(here, 'codeless-zero-transcript.pdf'), makePositionedPdf([
  CODELESS_ZERO.flatMap((line, i) => {
    const cells = line.split(/ {3,}/);
    const xs = cells.length === 4 ? [40, 260, 320, 380] : cells.length === 2 ? [40, 260] : [40];
    return cells.map((text, c) => ({ x: xs[c], y: 750 - 14 * i, text, size: 9 }));
  }),
]));
writeFileSync(join(here, 'banner-transcript.pdf'), makePositionedPdf(bannerPages()));
// A code-less record of two columns of one table (DGS 2026-12-05; invented
// school, student and courses): "Course   Credits Score   Term", the header's
// "Credits" and "Score" a single space apart over their two columns; rows of
// a title, a credit value, a letter grade and an academic year with its
// semester written short ("18-19(1)"); a title too long for its cell wraps
// around its values (first half above, values centred, the rest below); the
// issuer named only at the foot, as its undergraduate school.
function codelessAcademicYearPage() {
  const runs = [];
  const at = (x, y, text, size = 8) => runs.push({ x, y, text, size });
  // Nothing crosses the gutter between the columns (the layout's two-column
  // test): the heading sits left, the issuer's line right.
  at(40, 800, 'Example Record of Study', 11);
  at(40, 780, 'Name:'); at(75, 780, 'Sample Student');
  at(40, 768, 'Faculty: School of Invented Studies');
  const columns = [
    [
      ['Foundations of Imaginary Systems', '2.0', 'A', '18-19(1)'],
      ['University Example Laboratory (1)', '1.0', 'A', '18-19(1)'],
      ['Applied Sample Methods', '3.0', 'B', '18-19(2)'],
      ['Survey of the Invented Theory and the Practice of', 'Fictional Placeholder Inquiry', '3.0', 'B', '19-20(1)'],
      ['Mock Data Modeling', '3.0', 'A', '19-20(1)'],
      ['Elements of Pretend Logic', '2.0', 'B', '19-20(1)'],
      ['Sample Writing Seminar', '1.0', 'A', '19-20(2)'],
    ],
    [
      ['Imaginary Operating Systems', '3.5', 'A', '19-20(2)'],
      ['.Qrs Toolkit Workshop', '3.0', 'C', '19-20(2)'],
      ['Advanced Mock Analysis', '4.0', 'A', '20-21(1)'],
      ['Placeholder Algorithms', '3.0', 'A', '20-21(1)'],
      ['Fictional Harbour Design', '1.5', 'B', '20-21(2)'],
      ['Summer Field Sketching', '2.0', 'A', '20-21(3)'],
    ],
  ];
  columns.forEach((rows, c) => {
    const x0 = c === 0 ? 30 : 312;
    let y = 740;
    // Header words: "Credits" and "Score" set close together (a single space in the text).
    at(x0, y, 'Course'); at(x0 + 168, y, 'Credits'); at(x0 + 197, y, 'Score'); at(x0 + 228, y, 'Term');
    y -= 14;
    for (const row of rows) {
      const wrapped = row.length === 5;
      const [credits, grade, term] = row.slice(-3);
      if (wrapped) {
        at(x0, y + 4, row[0], 7);
        at(x0, y - 5, row[1], 7);
      } else at(x0, y, row[0], 7);
      at(x0 + 175, y, credits, 7); at(x0 + 203, y, grade, 7); at(x0 + 225, y, term, 7);
      y -= wrapped ? 22 : 14;
    }
  });
  at(330, 60, 'Undergraduate School of Example University', 8);
  at(330, 45, 'Issued on:'); at(400, 45, '2030-01-01');
  return [{ width: 595, height: 842, runs }];
}
writeFileSync(join(here, 'codeless-academic-year-transcript.pdf'), makePositionedPdf(codelessAcademicYearPage()));

// Notre Dame's official transcript as Parchment delivers it, for a student in
// the first semester (DGS 2026-10-14: "This looks like an ND transcript, but no
// course lines could be read from it"). Built from the SHAPE of the DGS's file
// as scripts/diagnose-transcript.mjs printed it (letters and digits masked) —
// every value here is invented: a portrait delivery cover in the vendor's
// manner (the wording is ours), then two landscape pages — the record, whose
// university letterhead is an image (no text names the university above the
// rows), and a legend. The rows in progress print "IN PROGRESS" after the
// credits, a one-letter cell beside each course number, and "IN PROGRESS
// WORK" under the term; the legend after "END OF TRANSCRIPT" holds lines the
// reader must not take for the record (a level word, a GPA sentence).
function ndParchmentNewStudentPages() {
  const cover = [
    { x: 160, y: 700, text: 'How to Authenticate This Official Transcript', size: 14 },
    { x: 72, y: 660, text: 'This document was delivered electronically to the recipient named in the order and is for that recipient only.', size: 9 },
    { x: 72, y: 646, text: 'Do not copy it or pass it on without the written consent of the person it describes.', size: 9 },
    { x: 72, y: 618, text: 'Printed Transcript:', size: 9 },
    { x: 72, y: 604, text: 'A printed copy can be checked against the security features described on its pages.', size: 9 },
    { x: 72, y: 576, text: 'Electronic Transcript:', size: 9 },
    { x: 72, y: 562, text: 'An electronic copy carries a digital signature; a PDF reader that shows signatures confirms it was not altered.', size: 9 },
    { x: 72, y: 548, text: 'A missing or invalid signature means the document should not be accepted.', size: 9 },
    { x: 72, y: 500, text: 'ABOUT THE SENDER: an electronic credential delivery service acting for the issuing university.', size: 9 },
    // Text drawn sideways along the edge — never body text.
    { x: 590, y: 120, text: 'Document certified electronically', size: 7, angle: 90 },
  ];
  const record = [];
  let y = 560;
  const line = (...cells) => {
    for (const [x, text] of cells) record.push({ x, y, text, size: 8 });
    y -= 11;
  };
  line([40, 'Student, Sample'], [470, 'Date Issued: 14-OCT-2026']);
  line([40, 'Student ID: XXXXX0000'], [470, 'Page:'], [520, '1']);
  line([40, 'Birth Date: 00-00-XXXX']);
  line([40, 'Record Of: Sam St']);
  line([40, 'Parchment DocumentID: ABCDEFGH']);
  line([40, 'sst0@nd.edu']);
  line([40, 'Course Level: Graduate']);
  line([40, 'Program: PhD - Computer Science & Engr']);
  line([40, 'College: College of Engineering']);
  line([40, 'Major: Computer Science & Engineering']);
  line([40, '__________________________________________________________________________________________________________']);
  line([40, 'THE GRADUATE SCHOOL'], [470, 'STUDENT RECORD']);
  line([40, 'SUBJ'], [75, 'NO'], [130, 'COURSE TITLE'], [330, 'CRD'], [365, 'GRD'], [400, 'PNTS']);
  line([40, 'UNIVERSITY OF NOTRE DAME CREDIT:']);
  line([40, 'Fall Semester 2026']);
  line([40, 'IN PROGRESS WORK']);
  for (const [num, title, cred] of [['60111 F', 'Complexity and Algorithms', '3.000'], ['60641 F', 'Graduate Operating Systems', '3.000'], ['60321 F', 'Computer Architecture I', '3.000'], ['63801 F', 'Graduate Research Seminar', '1.000']]) {
    line([40, 'CSE'], [75, num], [130, title], [330, `${cred} IN PROGRESS`]);
  }
  line([130, 'In Progress Credits'], [330, '10.000']);
  line([40, '********************** TRANSCRIPT TOTALS ***********************']);
  for (const label of ['NOTRE DAME', 'TRANSFER', 'OVERALL']) {
    line([40, label], [130, 'Ehrs:'], [180, '0.000 QPts:'], [250, '0.000']);
    line([40, 'GPA-Hrs:'], [130, '0.000'], [180, 'GPA:'], [250, '0.000']);
  }
  line([40, '********************** END OF TRANSCRIPT ***********************']);
  record.push({ x: 770, y: 90, text: 'Document certified electronically', size: 7, angle: 90 });
  const legend = [];
  y = 560;
  const legendLine = (...cells) => {
    for (const [x, text] of cells) legend.push({ x, y, text, size: 7 });
    y -= 10;
  };
  legendLine([40, 'GRADING SYSTEM - GRADUATE STUDENTS'], [420, 'CAMPUS CODES']);
  for (const [grade, points, meaning, code, place] of [['A', '4.000', 'Excellent', 'LA', 'London, England'], ['A-', '3.667', '', 'RE', 'Rome, Italy'], ['B+', '3.333', '', 'WA', 'Washington, DC'], ['B', '3.000', 'Good', 'CH', 'Chicago, Illinois'], ['S', '0', 'Satisfactory', 'DU', 'Dublin, Ireland'], ['U', '0', 'Unsatisfactory', '', '']]) {
    legendLine([40, grade], [70, points], [110, meaning], [420, code], [450, place]);
  }
  legendLine([40, 'Courses taught off campus show a campus code before the course title.']);
  legendLine([40, 'Good standing requires a cumulative GPA of 3.0.']);
  legendLine([40, 'Undergraduate']);
  legendLine([40, 'A course still in progress shows IN PROGRESS in place of a grade.']);
  return [cover, { runs: record, width: 792, height: 612 }, { runs: legend, width: 792, height: 612 }];
}
writeFileSync(join(here, 'nd-parchment-new-student-transcript.pdf'), makePositionedPdf(ndParchmentNewStudentPages()));

// The same transcript over a text watermark (2026-09-05: real UMass / Western
// Ontario transcripts repeat the university's name across the background —
// horizontal light-gray tiles here, plus a diagonal banner). Must parse
// identically to banner-transcript.pdf.
function watermarked(pages) {
  return pages.map((runs) => {
    const out = [...runs];
    for (let y = 775; y > 20; y -= 37) {
      for (const x of [15, 215, 415]) out.push({ x, y, text: 'Example Institute of Technology', size: 9, gray: 0.85 });
    }
    for (let y = 650; y > 100; y -= 180) out.push({ x: 80, y, text: 'EXAMPLE INSTITUTE OF TECHNOLOGY', size: 28, gray: 0.9, angle: 30 });
    return out;
  });
}
writeFileSync(join(here, 'banner-watermarked-transcript.pdf'), makePositionedPdf(watermarked(bannerPages())));
console.log('wrote nd-transcript.pdf, other-transcript.pdf, external-transcript.pdf, banner-transcript.pdf and banner-watermarked-transcript.pdf');
