// tests/security.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGES } from '../src/data/StagesData.js';
import {
  MAX_PLAYERS,
  MAX_NAME_LENGTH,
  safeJsonParse,
  sanitizePlayerName,
  isSafeImageUri,
  sanitizePlayersList,
  sanitizeRaceState,
  generateSecureId,
  secureRandom,
} from '../src/utils/security.js';

test('safeJsonParse strips prototype pollution keys and rejects oversized payloads', () => {
  const malicious = '{"name":"Ok","__proto__":{"polluted":true},"constructor":{"bad":1},"prototype":{"x":2}}';
  const parsed = safeJsonParse(malicious);
  assert.equal(parsed.name, 'Ok');
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, 'constructor'), false);
  assert.equal(({}).polluted, undefined);

  // Oversized string rejected
  const huge = `"${'a'.repeat(3_000_000)}"`;
  assert.equal(safeJsonParse(huge), null);
  assert.equal(safeJsonParse('{invalid json'), null);
});

test('sanitizePlayerName strips control chars, bidi overrides, collapses whitespace and caps length', () => {
  assert.equal(sanitizePlayerName('  Michi\u202E\u0007   666 \n\t '), 'Michi 666');
  assert.equal(sanitizePlayerName('\u200B\uFEFF   '), '');
  assert.equal(sanitizePlayerName('A'.repeat(50)).length, MAX_NAME_LENGTH);
  assert.equal(sanitizePlayerName(12345), '');
});

test('isSafeImageUri strictly allowlists raster data/blob/native URIs and blocks XSS/tracking URLs', () => {
  // Allowed
  assert.equal(isSafeImageUri('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(isSafeImageUri('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeImageUri('data:image/webp;base64,UklGRh4='), true);
  assert.equal(isSafeImageUri('blob:https://letape.vercel.app/550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isSafeImageUri('file:///var/mobile/Containers/avatar.jpg'), true);
  assert.equal(isSafeImageUri('content://media/external/images/123'), true);

  // Blocked
  assert.equal(isSafeImageUri('javascript:alert(1)'), false);
  assert.equal(isSafeImageUri('data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+'), false);
  assert.equal(isSafeImageUri('data:text/html;base64,PHNjcmlwdD4='), false);
  assert.equal(isSafeImageUri('https://evil.example/tracker.png'), false);
  assert.equal(isSafeImageUri('http://127.0.0.1/internal.png'), false);
  assert.equal(isSafeImageUri('file:///var/mobile/../../etc/passwd'), false);
  assert.equal(isSafeImageUri(`data:image/jpeg;base64,${'A'.repeat(250_000)}`), false);
});

test('sanitizePlayersList enforces max players, deduplicates IDs, and strips unsafe photos', () => {
  const input = Array.from({ length: 20 }, (_, i) => ({
    id: i === 1 ? 'p0' : `p${i}`,
    name: `Rider ${i}`,
    photo: i === 0 ? 'javascript:alert(1)' : 'data:image/png;base64,iVBORw0KGgo=',
    extraAdminFlag: true,
  }));

  const clean = sanitizePlayersList(input);
  assert.equal(clean.length, MAX_PLAYERS);
  assert.equal(clean[0].photo, null);
  assert.equal(clean[0].extraAdminFlag, undefined);
  assert.equal(new Set(clean.map((p) => p.id)).size, clean.length);
});

test('sanitizeRaceState rejects unknown/prototype stageKeys and clamps tampered values', () => {
  assert.equal(sanitizeRaceState({ stageKey: '__proto__', ps: [{ id: 'p1', name: 'A' }] }, STAGES), null);
  assert.equal(sanitizeRaceState({ stageKey: 'toString', ps: [{ id: 'p1', name: 'A' }] }, STAGES), null);
  assert.equal(sanitizeRaceState({ stageKey: 'nonexistent', ps: [{ id: 'p1', name: 'A' }] }, STAGES), null);

  const tampered = {
    stageKey: 'la_soif',
    pifPafDuration: 450,
    ravitoEnabled: 1,
    globalTimer: -999,
    st: 999999,
    spr: 1,
    sprintActivatorId: 'ghost_id',
    undoStack: [{ fake: true }],
    ps: [
      {
        id: 'p1',
        name: 'Alice\u202E',
        photo: 'https://evil.test/x.png',
        lvl: 999,
        t: -50,
        n: 1,
        revivesUsed: 99,
      },
      {
        id: 'p2',
        name: 'Bob',
        photo: 'data:image/jpeg;base64,/9j/4AAQ',
        lvl: -3,
        t: 99999999,
        n: 2,
      },
    ],
    ranking: [{ id: 'p1' }, { id: 'p1' }, { id: 'forged' }],
    ravitoVisited: {
      3: ['p1', 'forged', 'p1'],
      99: ['p1'],
      __proto__: ['p1'],
    },
    ravitoTriggered: {
      3: true,
      6: 'yes',
    },
  };

  const clean = sanitizeRaceState(tampered, STAGES);
  assert.ok(clean);
  assert.equal(clean.stageLength, 10);
  assert.equal(clean.pifPafDuration, 450);
  assert.equal(clean.ravitoEnabled, true);
  assert.deepEqual(clean.undoStack, []);
  assert.equal(clean.globalTimer, 0);
  assert.equal(clean.st, 3600);
  assert.equal(clean.sprintActivatorId, null);
  assert.equal(clean.ps[0].name, 'Alice');
  assert.equal(clean.ps[0].photo, null);
  assert.equal(clean.ps[0].lvl, 10);
  assert.equal(clean.ps[0].t, 0);
  assert.equal(clean.ps[0].revivesUsed, 10);
  assert.equal(clean.ps[1].revivesUsed, 0);
  assert.equal(clean.ps[1].lvl, 1);
  assert.equal(clean.ps[1].photo, 'data:image/jpeg;base64,/9j/4AAQ');
  assert.deepEqual(clean.ranking.map((r) => r.id), ['p1']);
  assert.deepEqual(clean.ravitoVisited[3], ['p1']);
  assert.equal(clean.ravitoVisited[99], undefined);
  assert.equal(clean.ravitoTriggered[3], true);
  assert.equal(clean.ravitoTriggered[6], undefined);
  assert.equal(typeof clean.hostToken, 'string');
  assert.equal(clean.hostToken.length >= 16, true);

  // Preserves an existing valid hostToken across save/restore
  const withToken = sanitizeRaceState({ ...tampered, hostToken: 'ht_valid_secret_token_12345' }, STAGES);
  assert.equal(withToken.hostToken, 'ht_valid_secret_token_12345');
});

test('generateSecureId and secureRandom produce valid values', () => {
  const ids = new Set(Array.from({ length: 50 }, () => generateSecureId('p')));
  assert.equal(ids.size, 50);
  for (let i = 0; i < 20; i++) {
    const r = secureRandom();
    assert.ok(r >= 0 && r < 1);
  }
});
