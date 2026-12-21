import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// ReportUpdateForm.jsx is a JSX component and these unit tests run on plain Node (no JSX transform),
// so the pure validation function is loaded from the component source itself. That exercises the exact
// shipped rules rather than a copy. The wiring guards below follow the source-reading pattern used in
// workflow-safety.test.mjs. Full component render tests would need a JSX runner (vitest + Testing
// Library), which this repo does not have yet.
const source = await readFile(new URL('../../src/components/ReportUpdateForm.jsx', import.meta.url), 'utf8');

async function loadValidateReportSubmission() {
  const match = source.match(/export function validateReportSubmission[\s\S]*?\n\}\n/);
  assert.ok(match, 'ReportUpdateForm.jsx must export a self-contained validateReportSubmission(report) function');
  const moduleUrl = `data:text/javascript;base64,${Buffer.from(match[0]).toString('base64')}`;
  return (await import(moduleUrl)).validateReportSubmission;
}

const validateReportSubmission = await loadValidateReportSubmission();

const validDetails = 'The IOC confirmed a quota place for the Netherlands in rowing.';
const baseReport = {
  category: 'missing_qualification',
  noc: '',
  sport: '',
  sourceUrl: '',
  details: validDetails,
  reporterEmail: '',
  website: ''
};

test('accepts a valid report with an https source link', () => {
  assert.deepEqual(validateReportSubmission({ ...baseReport, sourceUrl: 'https://www.ioc.org/news' }), {});
});

test('allows the optional source link to be empty or whitespace', () => {
  assert.deepEqual(validateReportSubmission(baseReport), {});
  assert.deepEqual(validateReportSubmission({ ...baseReport, sourceUrl: '   ' }), {});
});

test('measures the trimmed details against the 20 character minimum', () => {
  assert.deepEqual(validateReportSubmission({ ...baseReport, details: `  ${'x'.repeat(20)}  ` }), {});
  const errors = validateReportSubmission({ ...baseReport, details: `  ${'x'.repeat(19)}  ` });
  assert.ok(errors.details, 'expected a details error for 19 trimmed characters');
  assert.equal(errors.sourceUrl, undefined);
});

test('rejects details longer than 3000 characters after trimming', () => {
  assert.deepEqual(validateReportSubmission({ ...baseReport, details: 'x'.repeat(3000) }), {});
  const errors = validateReportSubmission({ ...baseReport, details: ` ${'x'.repeat(3001)} ` });
  assert.ok(errors.details, 'expected a details error for 3001 trimmed characters');
});

test('rejects non-https, non-url and incomplete source links', () => {
  for (const sourceUrl of [
    'http://www.ioc.org/news',
    'ftp://www.ioc.org/news',
    'javascript:alert(1)',
    'www.ioc.org/news',
    'https://'
  ]) {
    const errors = validateReportSubmission({ ...baseReport, sourceUrl });
    assert.ok(errors.sourceUrl, `expected a sourceUrl error for ${sourceUrl}`);
    assert.equal(errors.details, undefined);
  }
});

test('trims surrounding whitespace from an otherwise valid https link', () => {
  assert.deepEqual(validateReportSubmission({ ...baseReport, sourceUrl: '  https://www.ioc.org/news  ' }), {});
});

test('reports both fields independently', () => {
  const errors = validateReportSubmission({ ...baseReport, details: 'too short', sourceUrl: 'http://example.com' });
  assert.ok(errors.details);
  assert.ok(errors.sourceUrl);
});

test('the form opts out of native validation so the field-specific errors are shown', () => {
  assert.match(source, /<form[^>]*noValidate/);
});

test('each validated field exposes its error with aria-invalid and aria-describedby', () => {
  assert.match(source, /aria-invalid=\{errors\.sourceUrl/);
  assert.match(source, /aria-invalid=\{errors\.details/);
  assert.match(source, /aria-describedby=\{[\s\S]*?report-source-url-error/);
  assert.match(source, /aria-describedby=\{[\s\S]*?report-details-error/);
});

test('submission focuses the first invalid field and reserves an alert for failures', () => {
  assert.match(source, /firstInvalidField/);
  assert.match(source, /\.current\?\.focus\(\)/);
  assert.match(source, /role="alert"/);
  assert.match(source, /role="status"/);
});
