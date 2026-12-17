import test from 'node:test';
import assert from 'node:assert/strict';

import { analyze } from '../assets/stats.mjs';

function sampleRows() {
  const rows = [];
  for (let month = 1; month <= 12; month += 1) {
    rows.push({
      gameId: String(month),
      date: `2026-${String(month).padStart(2, '0')}-01`,
      doubles: false,
      myScore: 2,
      oppScore: 1,
      scoreChange: month === 1 ? -20 : month === 2 ? 25 : 1,
      oppUid: `s-${month}`
    });
  }
  for (let month = 1; month <= 12; month += 1) {
    rows.push({
      gameId: String(month + 12),
      date: `2026-${String(month).padStart(2, '0')}-02`,
      doubles: false,
      myScore: 1,
      oppScore: 2,
      scoreChange: 0,
      oppUid: `l-${month}`
    });
  }
  return rows;
}

test('matches Python annual statistics and story fields', () => {
  const report = analyze({
    uid: 'test',
    profile: { name: '测试选手', nickname: '小球', score: 1500, yearMaxScore: 1600 },
    matches: sampleRows()
  }, '2026-12-31');

  assert.equal(report.code, 'STAR');
  assert.equal(report.title, '逆风追分手');
  assert.deepEqual(report.scores, [100, 100, 100, 100]);
  assert.deepEqual(report.delta, [-20, 25, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(report.descs, ['单打24盘/总24盘', '12个月有比赛', '对手24人/单打24盘', '次月追回 20/20 分']);
  assert.equal(report.story.identity, '测试选手  /  小球');
  assert.equal(report.story.record, '12 胜 12 负');
  assert.equal(report.story.cues.length, 30);
  assert.equal(report.story.current, '当前积分  1500');
});

test('normalizes dates, duplicate games, score changes, and doubles', () => {
  const report = analyze({
    profile: { name: '小' },
    matches: [
      { gameId: 'a', date: '2026-06-01', myScore: 3, oppScore: 1, doubles: 'true', teammateName: 'TA', scoreChange: '1' },
      { gameId: 'a', date: '2026-06-01', myScore: 3, oppScore: 1, doubles: false, scoreChange: '99' },
      { gameId: 'b', date: '2025-12-31', myScore: 3, oppScore: 1, doubles: false },
      { gameId: 'c', date: '2026-06-02', myScore: 3, oppScore: 3, doubles: false },
      { date: '2026-06-03', myScore: 3, oppScore: 1, doubles: false, oppUid: '2' },
      { date: '2026-06-03', myScore: 3, oppScore: 1, doubles: false, oppUid: '2' }
    ]
  }, '2026-06-30');

  assert.equal(report.rows.length, 2);
  assert.deepEqual(report.rows.map((row) => row.gameId), ['a', 'row-5']);
  assert.equal(report.rows[0].doubles, true);
  assert.equal(report.rows[1].scoreChange, null);
  assert.equal(report.code, 'DB??');
  assert.equal(report.story.identity, '小');
  assert.match(report.story.cues[20][3], /TA/);
});

test('unknown recovery is marked with a question mark and sparse profiles stay exploratory', () => {
  const report = analyze({
    profile: { name: '稀疏球友' },
    matches: [
      { gameId: '1', date: '2026-01-01', myScore: 2, oppScore: 0, doubles: false, scoreChange: -15, oppUid: '9' }
    ]
  }, '2026-01-15');
  assert.deepEqual(report.scores, [100, 100, null, null]);
  assert.equal(report.code, 'ST??');
  assert.equal(report.title, '探索期球员');
  assert.deepEqual(report.comment, ['样本还在积累中，', '再多打几场就会更清晰。']);
});
