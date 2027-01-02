import assert from 'node:assert/strict';
import test from 'node:test';
import { SEASONS } from '../lib/battlepass.ts';
import {
  enhancePreview, findSlots, gameRegions, matchDocument, matchRewards,
  readDenominator, readOverviewId, rewardCandidates,
} from '../lib/requirements-scan.ts';

test('OVERVIEW-BP 코드가 있을 때만 따로 읽은 세 자리 숫자를 사용한다', () => {
  assert.equal(readOverviewId('OVERVIEW-BP-048', '048\n'), 48);
  assert.equal(readOverviewId('OVERVIEW-BP-048', '049'), 49);
  assert.equal(readOverviewId('overview - bp - 004', '004'), 4);
  assert.equal(readOverviewId('OVERVIEW-BP-048', '48'), null);
  assert.equal(readOverviewId('OVERVIEW-BP-048', '000'), null);
  assert.equal(readOverviewId('PAGE 11/11', '048'), null);
});

test('번호와 비용을 우선 대조하고 번호를 못 읽은 경우에만 영문명으로 검색한다', () => {
  const rewards = SEASONS[2].rewards;
  const ids = (overviewId: number | null, cost: number, title = 'UNTAR GEAR CRATE') =>
    rewardCandidates({ overviewId, title }, rewards, cost).map((item) => item.id);
  assert.deepEqual(ids(48, 23, ''), [48]);
  assert.deepEqual(ids(49, 29, ''), [49]);
  assert.deepEqual(ids(23, 5), [23]);
  assert.deepEqual(ids(48, 5), []);
  assert.deepEqual(ids(51, 5), []);
  assert.deepEqual(ids(null, 5), [19, 23]);
  assert.deepEqual(ids(null, 25, rewards[49].name), [50]);
});

test('두 모니터 전체 캡처에서 좌우 게임 영역을 분리하고 단일 화면은 유지한다', () => {
  const full = { x: 0, y: 0, width: 1920, height: 1080 };
  assert.deepEqual(gameRegions(1920, 1080), [full]);
  assert.deepEqual(gameRegions(3840, 1080), [full, { ...full, x: 1920 }]);
  assert.deepEqual(gameRegions(3200, 1080).slice(0, 2), [full, { ...full, x: 1280 }]);
  assert.deepEqual(gameRegions(1920, 2160), [full, { ...full, y: 1080 }]);
});

test('하단의 밝은 수량과 무관하게 어두운 문서의 명암을 살리고 투명도는 유지한다', () => {
  const pixels = new Uint8ClampedArray(4 * 10 * 10);
  for (let i = 0; i < 100; i++) {
    const shade = i >= 70 ? 255 : i % 2 ? 61 : 22;
    pixels.set([shade, shade, shade, 255], i * 4);
  }
  enhancePreview({ data: pixels, width: 10, height: 10 });
  assert.ok(pixels[4] - pixels[0] > 120);
  assert.ok(pixels[4] < 230);
  assert.equal(pixels[3], 255);
  assert.equal(pixels.at(-2), 255);
});

test('우상단 제목은 대소문자와 구두점을 무시하되 중복 보상을 구별한다', () => {
  const rewards = SEASONS[2].rewards;
  assert.deepEqual(matchRewards('PONOMAREV (AFTER BATTLE)', rewards).map((item) => item.id), [50]);
  assert.deepEqual(matchRewards('HK G3 SEF 7.62X51 BATTLE RIFLE', rewards).map((item) => item.id), [48]);
  assert.ok(matchRewards('UNTAR GEAR CRATE', rewards).length > 1);
  assert.deepEqual(matchRewards('CLAIM REWARD', rewards), []);
  assert.deepEqual(matchRewards('', rewards), []);
});

test('중복 보상은 요구량이 같은 후보와 해당 페이지를 유지한다', () => {
  const rewards = SEASONS[2].rewards;
  const crates = matchRewards('UNTAR GEAR CRATE', rewards, 5);
  assert.deepEqual(crates.map(({ page, id }) => [page, id]), [[4, 19], [5, 23]]);
  assert.deepEqual(matchRewards('UNTAR GEAR CRATE', rewards, 1).map((item) => item.id), [4]);
  assert.deepEqual(matchRewards('UNTAR GEAR CRATE', rewards, 0), matchRewards('UNTAR GEAR CRATE', rewards));
  assert.deepEqual(matchRewards('CLAIM REWARD', rewards, 5), []);
});

test('요구량은 분모만 사용하며 읽지 못한 값은 미정으로 둔다', () => {
  assert.equal(readDenominator('2/6'), 6);
  assert.equal(readDenominator('1 / 1\n'), 1);
  assert.equal(readDenominator('0/12'), 12);
  assert.equal(readDenominator('0/'), null);
  assert.equal(readDenominator('0/0'), null);
});

test('비활성 문서도 하단 재고와 대응하고 동점이면 직접 선택한다', () => {
  const refs = Array.from({ length: 8 }, (_, i) => Array.from({ length: 8 }, (_, k) => Number(i === k)));
  assert.equal(matchDocument(refs[3], refs), 'blueprint');
  refs[6] = refs[3];
  assert.equal(matchDocument(refs[3], refs), null);
});

test('수령 조건에 따라 높이가 달라진 1·5·7·8칸을 분리한다', () => {
  const width = 1920;
  const height = 500;
  for (const [n, size, y] of [[1, 64, 257], [5, 64, 305], [7, 54, 305], [8, 47, 305]]) {
    const data = new Uint8ClampedArray(width * height * 4).fill(168);
    const frame = { data, width, height, colorSpace: 'srgb' } as ImageData;
    assert.deepEqual(findSlots(frame), []);
    for (let i = 0; i < n; i++) {
      const x = 1440 + i * (size + 4);
      for (let row = y; row < y + 64; row++) {
        const offset = 4 * (row * width + x);
        data.fill(38, offset, offset + size * 4);
      }
    }
    const slots = findSlots(frame);
    assert.equal(slots.length, n);
    assert.equal(slots[0].y, y);
    assert.equal(slots[0].width, size);
  }
});
