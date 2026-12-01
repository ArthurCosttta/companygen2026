import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { validateCg1Artifact } from '../../shared/schemas/cg1/validator.mjs';
import { appendSessionTimelineEvent, querySessionTimeline } from '../../server/crash-telemetry.mjs';
import { appendSwarmCollabMessage, renderSwarmChatViewerHtml } from '../../scripts/cg/swarm-feed.mjs';

test('CG/1.0 validator verifies delta, repair-envelope and new post-HTML image-briefs schemas cleanly', () => {
  const okDelta = validateCg1Artifact('delta', {
    schemaVersion: 'cg/1.0',
    storeId: 'test',
    baseRevision: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    pageId: 'home',
    sectionId: 'hours',
    status: 'ready',
    question: null,
    ops: [
      {
        op: 'request_data_change',
        target: 'hours',
        field: 'hours',
        value: [
          {
            days: 'Segunda a sexta',
            hours: '08:00–18:00',
          },
        ],
      },
    ],
    manifestPatch: {
      upsertControls: [],
      removeControlIds: [],
      upsertPlacements: [],
      removePlacementIds: [],
      upsertGrids: [],
      removeGridIds: [],
    },
  });
  assert.equal(okDelta.ok, true, `Delta errors: ${JSON.stringify(okDelta.errors)}`);

  const okImageBriefs = validateCg1Artifact('image-briefs', {
    schemaVersion: 'cg/1.0',
    storeId: 'store_demo',
    baseRevision: 'rev_100',
    briefs: [
      {
        placementId: 'pl_hero_01',
        assetKey: 'hero:principal',
        role: 'hero',
        ratio: '16:9',
        targetWidthPx: 1344,
        targetHeightPx: 768,
        fit: 'cover',
        lightSafeZone: true,
        negativeZoneHint: 'Keep left 40% clean off-white negative space for H1',
        promptEn: 'Minimalist bright daylight photography of stationery desk on warm white ceramic tabletop',
        negativePrompt: 'dark background, text, buttons, watermark, ui',
        executionMode: 'on_demand_slot',
        requiresHumanFidelityCheck: false,
      },
    ],
  });
  assert.equal(okImageBriefs.ok, true, `ImageBriefs errors: ${JSON.stringify(okImageBriefs.errors)}`);

  const invalidImageBriefs = validateCg1Artifact('image-briefs', {
    schemaVersion: 'cg/1.0',
    storeId: 'store_demo',
    baseRevision: 'rev_100',
    briefs: [
      {
        placementId: 'pl_bad',
        assetKey: 'sku:1',
        role: 'product',
        ratio: '1:1',
        targetWidthPx: 64,
        targetHeightPx: 1024,
      },
    ],
  });
  assert.equal(invalidImageBriefs.ok, false);
  assert.ok(invalidImageBriefs.errors.length >= 1);
});

test('Session X-Ray logs SES-XXXX actions, scrubs PII and generates diagnostic capsule', async () => {
  const tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'cg-xray-test-'));
  try {
    await appendSessionTimelineEvent({
      root: tmpRoot,
      userId: 'merchant_1',
      sessionId: 'SES-9F4K2A',
      correlationId: 'COR-1001',
      phase: 'F0_SPREADSHEET',
      event: 'ingested_2_sheets',
      status: 200,
      revisions: { catalogRevision: 'cat_1' },
      details: { count: 42 },
    });
    await appendSessionTimelineEvent({
      root: tmpRoot,
      userId: 'merchant_1',
      sessionId: 'SES-9F4K2A',
      correlationId: 'COR-1002',
      phase: 'F3_INSPECTOR_DELTA',
      event: 'delta_error',
      status: 409,
      revisions: { baseRevision: 'rev_1' },
      details: {
        endpoint: '/api/store-molde/patch-section',
        message: 'Conflito para Bearer eyJhbGciOi.TokenFake.SigFake',
      },
    });

    const xray = await querySessionTimeline({
      root: tmpRoot,
      sessionId: 'SES-9F4K2A',
    });
    assert.equal(xray.ok, true);
    assert.equal(xray.ownerId, 'merchant_1');
    assert.equal(xray.eventCount, 2);
    assert.equal(xray.errorCount, 1);
    assert.ok(xray.phasesSeen.includes('F3_INSPECTOR_DELTA'));
    assert.ok(!JSON.stringify(xray).includes('TokenFake'));
    assert.ok(xray.aiDiagnosticCapsule.suspectedFiles.length >= 1);
  } finally {
    await rm(tmpRoot, { recursive: true, force: true });
  }
});

test('Swarm Collab Feed records learned actions and renders standalone HTML chat viewer', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'cg-swarm-feed-'));
  try {
    await appendSwarmCollabMessage(tmpDir, {
      agent: 'builder-schemas',
      lens: 'ontology_guardian',
      wave: 'Onda 1',
      status: 'verified',
      did: 'Instalados 11 schemas CG/1.0 e criado validador único.',
      learnedAction: {
        id: 'ACT-VALIDATE-CG1',
        callable: 'validateCg1Artifact(kind, data)',
      },
      howOthersCanUse: 'Chamar antes de gravar qualquer payload da trilha.',
    });
    const outFile = await renderSwarmChatViewerHtml(tmpDir, path.join(tmpDir, 'viewer.html'));
    assert.equal(existsSync(outFile), true);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
