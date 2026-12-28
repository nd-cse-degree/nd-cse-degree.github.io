/** @OnlyCurrentDoc */
/**
 * CSE-Degree-Checking-Rules: in every tab with a `decided_on` column — Courses,
 * NonCSECourses and ExternalCourses today — that column is filled in
 * automatically with when anything in its row was last written, and by whom:
 * "12/28/2026 11:05:12 by tjung".
 *  - When: DGS 2026-12-05, for ExternalCourses ("make 'decided_on' updated
 *    automatically by the last time anything was written to that row"), as date
 *    and time, in the spreadsheet's time zone (Eastern). Courses has the column
 *    since 2026-12-08, and NonCSECourses, the tab of Notre Dame's other
 *    departments, since it was made (2026-12-26).
 *  - Who: DGS 2026-12-08 ("In addition to the change date/time, can you also
 *    log who made the change?"). It was a note on the cell until 2026-12-28
 *    (DGS: "Don't put it in the note. Put it in the value."). A value is
 *    public, as a note was not: the whole sheet is published to the web, and
 *    the app's public GitHub repository copies these tabs. So it is the NetID,
 *    the part of the address before the @, never the whole address.
 *  - The cell is text, not a date, so sorting by this column does not put the
 *    rows in order of time.
 *  - Not a record: every editor of the sheet can change this bound script
 *    (Extensions > Apps Script), and the trigger below then runs their version
 *    as the DGS. decided_on is a convenience; File > Version history is the
 *    record (red-team RT-221, 2026-12-11).
 *
 * INSTALL (once, by the DGS — the account the protected decided_on columns
 * allow to write):
 *  1. Open the sheet, choose Extensions > Apps Script, replace everything in
 *     the editor with this file, and click Save (the disk icon).
 *  2. In the same window, open Triggers (the alarm clock on the left), click
 *     "Add Trigger" and choose: function stampDecidedOn, deployment Head,
 *     event source "From spreadsheet", event type "On edit". Save, and allow
 *     access when Google asks: "@OnlyCurrentDoc" above limits it to this one
 *     spreadsheet.
 * To check it, change a cell of any course row and watch its decided_on
 * become now, by you. A newer version of this file needs only step 1: the
 * trigger runs whatever is saved. To remove it, delete the trigger (Triggers)
 * and this file.
 *
 * WHY A TRIGGER YOU INSTALL (DGS 2026-12-08: the decided_on columns are
 * protected so that only the DGS can change them — "Regardless, can you let it
 * be updated if someone else changes the row values?"). The previous version
 * was a simple onEdit, which Google runs as the person editing. That person
 * may not write a protected column, so their edits left the date as it was.
 * A trigger the DGS installs runs as the DGS, whoever edits the row, and it is
 * also the kind Google tells who made the edit. The function is deliberately
 * not named onEdit, which Google would run a second time as a simple trigger.
 *
 * WHAT IT DOES, on an edit a person makes in such a tab (typing, pasting, a
 * dropdown, deleting):
 *  - each row the edit touched that is a real row of the tab gets the date and
 *    time now and their NetID in decided_on.
 *    A real row in ExternalCourses has its university and course_id filled;
 *    in Courses and NonCSECourses, a course_id the app reads as one
 *    ("CSE 60641", "MATH 60210"); in any other tab, its first column filled;
 *  - a row the edit left empty loses its date too, so no stray date stays
 *    behind (the app would read a row holding only a date as a broken row);
 *  - any other row — a note line, such as a university with no course_id, or
 *    words in the course_id column of Courses or NonCSECourses — is left
 *    alone, since a date would turn the note line into a broken row;
 *  - an edit to decided_on by itself is a date typed by hand, and it stays,
 *    with " by <who typed it>" after it unless it already says by whom;
 *  - a note left on a cell it writes is taken away;
 *  - edits to the header row, or to the explanation right of the table (past
 *    its last named column), change nothing.
 * It finds its columns by their header names, so the columns may be moved.
 *
 * WHAT IT CANNOT SEE (Google's rule for triggers): changes made through the
 * Sheets API (Claude's included, which therefore writes the same value itself:
 * MAINTENANCE.md, "The sheet's script") or by another script, and rows inserted
 * or deleted whole. Google names the editor only for accounts of the sheet
 * owner's own Workspace (nd.edu); for anyone else the value says so. The degree
 * self-check app only READS this sheet and never uses decided_on
 * (data/README.md).
 */

/** The header names a real row must have filled, by tab. A tab not listed
 * needs its first column filled. `courseId` names a column that must also hold
 * a course id in the app's form (src/data/parse.ts COURSE_ID_RE, compared, as
 * the app compares it, in capitals with single spaces). */
var REAL_ROW = {
  ExternalCourses: { filled: ['university', 'course_id'] },
  Courses: { filled: ['course_id'], courseId: 'course_id' },
  NonCSECourses: { filled: ['course_id'], courseId: 'course_id' },
};
var COURSE_ID = /^[A-Z]{2,5} \d{5}$/;

function stampDecidedOn(e) {
  if (!e || !e.range) return;
  var sheet = e.range.getSheet();
  var width = sheet.getLastColumn();
  if (width < 1) return;
  var header = sheet.getRange(1, 1, 1, width).getValues()[0].map(function (h) {
    return String(h).trim();
  });
  var stampCol = header.indexOf('decided_on') + 1;
  if (stampCol === 0) return;
  var rule = REAL_ROW[sheet.getName()] || { filled: [header[0]] };
  var filledCols = rule.filled.map(function (name) {
    return header.indexOf(name) + 1;
  });
  if (filledCols.indexOf(0) !== -1) return;
  var idCol = rule.courseId ? header.indexOf(rule.courseId) + 1 : 0;
  // The table ends at its last named column; the explanation beyond it is not the table.
  var tableCols = 0;
  for (var c = 0; c < header.length; c++) if (header[c] !== '') tableCols = c + 1;

  var top = Math.max(e.range.getRow(), 2);
  var bottom = e.range.getLastRow();
  var left = e.range.getColumn();
  var right = e.range.getLastColumn();
  if (bottom < top || left > tableCols) return;
  var by = ' by ' + editorOf(e);
  var zone = sheet.getParent().getSpreadsheetTimeZone();
  var target = sheet.getRange(top, stampCol, bottom - top + 1, 1);

  if (left === stampCol && right === stampCol) {
    // A date typed by hand: it stays, and says who typed it unless it names someone already.
    write(target, target.getValues().map(function (row) {
      var typed = asText(row[0], zone);
      return typed === '' || / by \S/.test(typed) ? typed : typed + by;
    }));
    return;
  }

  var now = asText(new Date(), zone) + by;
  var rows = sheet.getRange(top, 1, bottom - top + 1, tableCols).getValues();
  write(target, rows.map(function (row) {
    var cell = function (col) {
      return String(row[col - 1]).trim();
    };
    // An unticked box is no entry: ExternalCourses has one in every row, used or not.
    var anythingElse = row.some(function (value, j) {
      return j + 1 !== stampCol && value !== false && String(value).trim() !== '';
    });
    var real =
      filledCols.every(function (col) {
        return cell(col) !== '';
      }) &&
      (idCol === 0 || COURSE_ID.test(cell(idCol).toUpperCase().replace(/\s+/g, ' ')));
    if (!anythingElse) return '';
    return real ? now : asText(row[stampCol - 1], zone);
  }));
}

/** A cell's value as this column writes it: a date as "12/28/2026 11:05:12",
 * anything else as the text it is. */
function asText(value, zone) {
  return Object.prototype.toString.call(value) === '[object Date]'
    ? Utilities.formatDate(value, zone, 'M/d/yyyy H:mm:ss')
    : String(value).trim();
}

/** Writes the decided_on cells, one text per row, as plain text ("@"), so that
 * Sheets never turns one back into a date. */
function write(target, texts) {
  target.setNumberFormat('@');
  target.setValues(texts.map(function (text) {
    return [text];
  }));
  target.clearNote();
}

/** The NetID of the person who made the edit: the part before the @ of the
 * address Google gives to a trigger the DGS installed. Google gives it for an
 * account of the sheet owner's own Workspace (nd.edu), and none for anyone else. */
function editorOf(e) {
  var email = '';
  try {
    email = e.user ? String(e.user.getEmail() || '') : '';
  } catch (err) {
    email = '';
  }
  return email !== '' ? email.split('@')[0] : 'an editor outside nd.edu';
}
