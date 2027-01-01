import assert from 'node:assert/strict';
import test from 'node:test';
import { latestScreenshot, pastedImage } from '../lib/screenshot-input.ts';

test('PrtSc 이미지가 파일 목록 없이 클립보드 항목으로만 전달돼도 읽는다', () => {
  const image = new File(['pixels'], 'image.png', { type: 'image/png' });
  const transfer = {
    items: [{ kind: 'file', type: 'image/png', getAsFile: () => image }],
    files: [],
  } as unknown as DataTransfer;
  assert.equal(pastedImage(transfer), image);
});

test('파일 복사, 빈 클립보드와 일반 텍스트를 구분한다', () => {
  const image = new File(['pixels'], 'shot.PNG');
  const files = [new File(['text'], 'notes.txt'), image];
  assert.equal(pastedImage({ items: [], files } as unknown as DataTransfer), image);
  assert.equal(pastedImage(null), null);
  assert.equal(pastedImage({ items: [], files: files.slice(0, 1) } as unknown as DataTransfer), null);
});

test('연결한 폴더에서 파일명 순서와 관계없이 가장 최근 이미지 한 장을 고른다', async () => {
  const latest = new File(['new'], 'a.png', { lastModified: 100 });
  const files = [latest, new File(['old'], 'b.jpg', { lastModified: 20 }), new File(['other'], 'c.txt', { lastModified: 200 })];
  const folder = {
    async *values() {
      for (const file of files) {
        yield { kind: 'file', name: file.name, getFile: async () => file } as FileSystemFileHandle;
      }
    },
  };
  assert.equal(await latestScreenshot(folder), latest);
  files.length = 0;
  await assert.rejects(latestScreenshot(folder), /스크린샷이 없습니다/);
});
