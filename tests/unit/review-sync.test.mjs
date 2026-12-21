import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeReviewCandidates, syncReviewCandidates } from '../../scripts/sync-review-candidates-to-supabase.mjs';

const baseUrl = 'https://example.supabase.co';
const key = 'service-role-test-key';
const candidates = [
  {
    id: 'already-approved',
    source_id: 'if-example',
    source_url: 'https://if.example.org/a',
    extracted_evidence: 'Approved evidence',
    reason: 'Official report',
    detected_at: '2026-09-02T00:00:00.000Z'
  },
  {
    id: 'new-candidate',
    source_id: 'if-example',
    source_url: 'https://if.example.org/b',
    extracted_evidence: 'New evidence',
    reason: 'Official report',
    detected_at: '2026-09-02T00:00:00.000Z'
  }
];

test('merges manual and discovered candidates without duplicating a reviewed ID', () => {
  const merged = mergeReviewCandidates(
    [
      { id: 'manual-candidate', reason: 'Reviewed research' },
      { id: 'shared-candidate', reason: 'Manual source' }
    ],
    [
      { id: 'shared-candidate', reason: 'Daily scan' },
      { id: 'discovered-candidate', reason: 'Daily scan' }
    ]
  );

  assert.deepEqual(merged, [
    { id: 'manual-candidate', reason: 'Reviewed research' },
    { id: 'shared-candidate', reason: 'Manual source' },
    { id: 'discovered-candidate', reason: 'Daily scan' }
  ]);
});

test('sync accepts a manually researched candidate whose source is pre-filled for approval', async () => {
  let posted = null;
  await syncReviewCandidates({
    candidates: [
      {
        id: 'manual-candidate',
        sourceUrl: 'https://if.example.org/official-announcement',
        extractedEvidence: 'Official confirmation.',
        reason: 'Review this official source.',
        detectedAt: '2026-09-03T00:00:00.000Z',
        suggestedRecord: { sourceId: 'if-example' }
      }
    ],
    supabaseUrl: baseUrl,
    serviceRoleKey: key,
    fetchImpl: async (url, options = {}) => {
      if (options.method === 'POST') {
        posted = JSON.parse(options.body);
        return new Response(null, { status: 201 });
      }
      return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
    }
  });

  assert.equal(posted[0].source_id, 'if-example');
});

test('inserts only new review candidates and preserves resolved decisions', async () => {
  const requests = [];
  const result = await syncReviewCandidates({
    candidates,
    supabaseUrl: baseUrl,
    serviceRoleKey: key,
    fetchImpl: async (url, options = {}) => {
      requests.push({ url, options });
      if (options.method === 'POST') return new Response(null, { status: 201 });
      if (new URL(url).searchParams.get('id')?.startsWith('gt.')) return new Response('[]');
      return new Response(
        JSON.stringify([
          { id: 'already-approved', status: 'approved', confirmation_record: { id: 'approved-already-approved' } },
          { id: 'review-later', status: 'review_later', confirmation_record: null }
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
  });

  assert.deepEqual(result, { insertedCount: 1, updatedEvidenceCount: 0, restoredApprovalCount: 0, existingCount: 2 });
  assert.equal(requests.filter((request) => request.options.method === 'POST').length, 1);
  assert.deepEqual(
    JSON.parse(requests.find((request) => request.options.method === 'POST').options.body).map(
      (candidate) => candidate.id
    ),
    ['new-candidate']
  );
  assert.equal(
    requests.some((request) => request.options.method === 'PATCH'),
    false
  );
});

test('repairs only a reset approval that still has its confirmation record', async () => {
  const requests = [];
  const result = await syncReviewCandidates({
    candidates: [],
    supabaseUrl: baseUrl,
    serviceRoleKey: key,
    fetchImpl: async (url, options = {}) => {
      requests.push({ url, options });
      if (options.method === 'PATCH') return new Response(null, { status: 204 });
      if (new URL(url).searchParams.get('id')?.startsWith('gt.')) return new Response('[]');
      return new Response(
        JSON.stringify([
          { id: 'reset-approval', status: 'pending', confirmation_record: { id: 'approved-reset-approval' } },
          { id: 'ordinary-pending', status: 'pending', confirmation_record: null }
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
  });

  assert.deepEqual(result, { insertedCount: 0, updatedEvidenceCount: 0, restoredApprovalCount: 1, existingCount: 2 });
  const repair = requests.find((request) => request.options.method === 'PATCH');
  assert.match(repair.url, /id=eq\.reset-approval/);
  assert.deepEqual(JSON.parse(repair.options.body), { status: 'approved' });
});

test('updates changed pending evidence in place without reopening a review', async () => {
  const requests = [];
  const result = await syncReviewCandidates({
    candidates: [
      {
        id: 'manual-official-correction',
        sourceId: 'if-example',
        sourceUrl: 'https://if.example.org/new-announcement',
        extractedEvidence: 'Updated official evidence.',
        reason: 'Official web discovery found a possible allocation.',
        detectedAt: '2026-09-05T00:00:00.000Z'
      }
    ],
    supabaseUrl: baseUrl,
    serviceRoleKey: key,
    fetchImpl: async (url, options = {}) => {
      requests.push({ url, options });
      if (options.method === 'PATCH') return new Response(null, { status: 204 });
      if (new URL(url).searchParams.get('id')?.startsWith('gt.')) return new Response('[]');
      return new Response(
        JSON.stringify([
          {
            id: 'manual-official-correction',
            status: 'review_later',
            confirmation_record: null,
            source_url: 'https://if.example.org/old-announcement',
            extracted_evidence: 'Older official evidence.',
            reason: 'Official web discovery found a possible allocation.',
            suggested_record: null
          }
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
  });

  assert.deepEqual(result, { insertedCount: 0, updatedEvidenceCount: 1, restoredApprovalCount: 0, existingCount: 1 });
  const update = requests.find((request) => request.options.method === 'PATCH');
  assert.match(update.url, /manual-official-correction/);
  assert.equal(JSON.parse(update.options.body).source_url, 'https://if.example.org/new-announcement');
  assert.equal(JSON.parse(update.options.body).status, undefined);
});

test('sync inserts manual approvals and rejections with their resolution and confirmation record', async () => {
  let posted = null;
  const record = {
    id: 'approved-record',
    sourceId: 'if-example',
    verifiedAt: '2026-12-21T12:56:01.636Z'
  };
  const result = await syncReviewCandidates({
    candidates: [
      {
        id: 'manual-approved',
        sourceId: 'if-example',
        resolution: 'approved',
        sourceUrl: 'https://if.example.org/approved',
        extractedEvidence: 'Approved evidence',
        reason: 'Approved after verification',
        detectedAt: '2026-12-21T12:38:09.931Z',
        resolvedAt: '2026-12-21T12:56:01.636Z',
        suggestedRecord: record,
        record
      },
      {
        id: 'manual-rejected',
        sourceId: 'if-example',
        resolution: 'rejected',
        sourceUrl: 'https://if.example.org/rejected',
        extractedEvidence: 'Rejected evidence',
        reason: 'Rejected for this source version',
        detectedAt: '2026-12-21T12:38:09.931Z',
        resolvedAt: '2026-12-21T12:56:01.636Z',
        suggestedRecord: { sourceId: 'if-example' }
      }
    ],
    supabaseUrl: baseUrl,
    serviceRoleKey: key,
    fetchImpl: async (url, options = {}) => {
      if (options.method === 'POST') {
        posted = JSON.parse(options.body);
        return new Response(null, { status: 201 });
      }
      return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
    }
  });

  assert.equal(result.insertedCount, 2);
  assert.equal(posted[0].status, 'approved');
  assert.deepEqual(posted[0].confirmation_record, record);
  assert.equal(posted[0].resolved_at, '2026-12-21T12:56:01.636Z');
  assert.equal(posted[1].status, 'rejected');
  assert.equal(posted[1].confirmation_record, null);
  assert.equal(posted[1].resolved_at, '2026-12-21T12:56:01.636Z');
});

test('a manual rejection wins over a pending artifact and a stale confirmation record', async () => {
  const requests = [];
  const suggestedRecord = { id: 'suggested-record', sourceId: 'if-example' };
  const result = await syncReviewCandidates({
    candidates: [
      {
        id: 'manual-rejected',
        sourceId: 'if-example',
        resolution: 'rejected',
        sourceUrl: 'https://if.example.org/evidence',
        extractedEvidence: 'Same evidence',
        reason: 'Same reason',
        detectedAt: '2026-12-21T12:38:09.931Z',
        resolvedAt: '2026-12-21T12:56:01.636Z',
        suggestedRecord
      }
    ],
    supabaseUrl: baseUrl,
    serviceRoleKey: key,
    fetchImpl: async (url, options = {}) => {
      requests.push({ url, options });
      if (options.method === 'PATCH') return new Response(null, { status: 204 });
      if (new URL(url).searchParams.get('id')?.startsWith('gt.')) return new Response('[]');
      return new Response(
        JSON.stringify([
          {
            id: 'manual-rejected',
            status: 'pending',
            confirmation_record: { id: 'stale-confirmation' },
            source_url: 'https://if.example.org/evidence',
            extracted_evidence: 'Same evidence',
            reason: 'Same reason',
            suggested_record: suggestedRecord
          }
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
  });

  assert.equal(result.restoredApprovalCount, 0);
  assert.equal(result.updatedEvidenceCount, 1);
  const updates = requests.filter((request) => request.options.method === 'PATCH');
  assert.equal(updates.length, 1);
  const payload = JSON.parse(updates[0].options.body);
  assert.equal(payload.status, 'rejected');
  assert.equal(payload.confirmation_record, null);
  assert.equal(payload.resolved_at, '2026-12-21T12:56:01.636Z');
});
