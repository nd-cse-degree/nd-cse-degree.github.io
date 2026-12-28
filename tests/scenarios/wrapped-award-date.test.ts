import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseExternalTranscript } from '../../src/transcript/external.ts';

describe('an award date in its own cell on a scanned degree header', () => {
  const scan = (header: string, ...key: string[]) => {
    const lines = [
      'PINE CREST INSTITUTE OF ACOUSTICS',
      'Official academic transcript',
      header,
      'Course Number   Course Title   Credits   Grade',
      'Fall 2034',
      'AZ 74123   Resonator Workshop   4   A',
      'Spring 2035',
      'AZ 74129   Acoustic Design   4   B',
      ...key,
    ];
    return parseExternalTranscript(lines, lines.map(() => 67));
  };

  it('leaves the award date open when the scan only reads the earlier date', () => {
    const result = scan('Aug. 2032   Degree Conferred   Bachelor of Arts   —   Date Conferred');
    assert.equal(result.bachelorsConferred, true);
    assert.equal(result.bachelorsConferredOn, undefined);
    assert.equal(result.courses.length, 2);
    assert.ok(result.courses.every(row => row.level !== 'graduate'));
  });

  it('uses the date in the award cell when the scan can read it', () => {
    const result = scan('Aug. 2032   Degree Conferred   Bachelor of Arts   Date Conferred   June 2035');
    assert.equal(result.bachelorsConferredOn, '2035-06-15');
    assert.deepEqual(result.courses.map(row => row.level), ['undergraduate', 'undergraduate']);
  });
});
