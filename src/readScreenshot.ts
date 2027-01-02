/// <reference types="vite/client" />
import { createWorker, OEM, PSM } from 'tesseract.js';
import workerPath from 'tesseract.js/dist/worker.min.js?url';
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import english from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url';
import { INVENTORY_DOCUMENT_IDS } from '@/lib/battlepass';
import { findSlots, gameRegions, iconSignature, matchDocument, readDenominator, readOverviewId, type Box } from '@/lib/requirements-scan';

function canvas(width: number, height: number) {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return element.getContext('2d', { willReadFrequently: true })!;
}

function crop(source: HTMLCanvasElement, box: Box, zoom = 1) {
  const ctx = canvas(box.width * zoom, box.height * zoom);
  ctx.drawImage(source, box.x, box.y, box.width, box.height, 0, 0, ctx.canvas.width, ctx.canvas.height);
  return ctx.canvas;
}

// Both disabled and available cells use light text, with very different contrast.
function quantityImage(source: HTMLCanvasElement, slot: Box) {
  const width = 34;
  const area = crop(source, { x: slot.x + slot.width - width - 2, y: slot.y + 46, width, height: 16 });
  const ctx = area.getContext('2d')!;
  const pixels = ctx.getImageData(0, 0, width, 16);
  let peak = 0;
  for (let y = 2; y < 14; y++) {
    for (let x = width - 10; x < width; x++) {
      peak = Math.max(peak, pixels.data[4 * (y * width + x) + 1]);
    }
  }
  for (let i = 0; i < pixels.data.length; i += 4) {
    const ink = pixels.data[i + 1] > peak * 0.68;
    pixels.data.fill(ink ? 0 : 255, i, i + 3);
  }
  ctx.putImageData(pixels, 0, 0);
  // The slash rises diagonally to the left of the right-aligned denominator.
  function slashScore(start: number) {
    let score = 0;
    for (let y = 2; y <= 13; y++) {
      const x = start + Math.round((13 - y) * 0.7);
      const dark = (dx: number) => pixels.data[4 * (y * width + x + dx)] === 0;
      if (dark(0)) score += 2;
      if (dark(-2)) score--;
      if (dark(2)) score--;
    }
    return score;
  }
  const bestSlash = (start: number) => Math.max(...[0, 1, 2, 3, 4, 5].map((n) => slashScore(start + n)));
  const digits = bestSlash(2) > bestSlash(12) ? 2 : 1;
  const enlarged = canvas(digits * 50 + 40, 120);
  enlarged.fillStyle = 'white';
  enlarged.fillRect(0, 0, enlarged.canvas.width, 120);
  enlarged.drawImage(area, width - digits * 10, 0, digits * 10, 16, 20, 20, digits * 50, 80);
  return { image: enlarged.canvas, digits };
}

async function readCount(worker: Awaited<ReturnType<typeof createWorker>>, { image, digits }: ReturnType<typeof quantityImage>) {
  await worker.setParameters({
    tessedit_char_whitelist: '0123456789',
    tessedit_pageseg_mode: digits === 2 ? PSM.SINGLE_WORD : PSM.SINGLE_CHAR,
  });
  const { data } = await worker.recognize(image);
  if (/^[1-9]\d?$/.test(data.text.trim()) && data.text.trim().length === digits) return Number(data.text);

  // Some isolated digits are read as letters. Give the OCR engine a numeric prefix.
  const line = canvas(image.width + 80, image.height);
  line.fillStyle = 'white';
  line.fillRect(0, 0, 80, image.height);
  line.font = 'bold 74px monospace';
  line.fillStyle = 'black';
  line.fillText('0/', 10, 88);
  line.drawImage(image, 80, 0);
  await worker.setParameters({ tessedit_char_whitelist: '0123456789/', tessedit_pageseg_mode: PSM.SINGLE_LINE });
  const value = readDenominator((await worker.recognize(line.canvas)).data.text);
  // A slash fragment can be recognized as a leading digit in narrow cells.
  return digits === 1 && value ? value % 10 || null : value;
}

async function readOverview(worker: Awaited<ReturnType<typeof createWorker>>, source: HTMLCanvasElement) {
  // The item code is centered on the sheet and stays in Latin characters across languages.
  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_LINE,
    tessedit_char_whitelist: 'OVERVIEWBP-0123456789',
  });
  const code = crop(source, { x: source.width / 2 - 340, y: 765, width: 155, height: 26 }, 5);
  const line = (await worker.recognize(code)).data.text;
  // Read the suffix separately: the paper texture can turn 049 into 048 in line mode.
  await worker.setParameters({ tessedit_char_whitelist: '0123456789' });
  const digits = crop(source, { x: source.width / 2 - 238, y: 768, width: 42, height: 22 }, 5);
  return readOverviewId(line, (await worker.recognize(digits)).data.text);
}

function loadWorker() {
  const langPath = new URL('.', new URL(english, window.location.href)).href;
  // The worker reports model initialization failures through errorHandler.
  return new Promise<Awaited<ReturnType<typeof createWorker>>>((resolve, reject) => {
    createWorker('eng', OEM.LSTM_ONLY, {
      workerPath, corePath, langPath, workerBlobURL: false, cacheMethod: 'none',
      errorHandler: () => reject(new Error('문자 인식 파일을 불러오지 못했습니다. 화면을 새로고침해 주세요.')),
    }).then(resolve, reject);
  });
}

function locateBattlePass(bitmap: ImageBitmap) {
  const { width, height } = bitmap;
  for (const box of gameRegions(width, height)) {
    const ctx = canvas(Math.round(box.width * 1080 / box.height), 1080);
    ctx.drawImage(bitmap, box.x, box.y, box.width, box.height, 0, 0, ctx.canvas.width, 1080);
    const frame = ctx.getImageData(0, 0, ctx.canvas.width, 1080);
    const slots = findSlots(frame);
    if (slots.length) return { ctx, frame, slots };
  }
  throw new Error(`요구 문서 칸을 찾지 못했습니다 (${width}×${height}). 게임 창에서 Alt+PrtSc로 캡처한 뒤 Ctrl+V로 붙여넣으세요.`);
}

export async function readScreenshot(file: Blob) {
  const bitmap = await createImageBitmap(file);
  let capture;
  try {
    capture = locateBattlePass(bitmap);
  } finally {
    bitmap.close();
  }
  const { ctx, frame, slots } = capture;

  const inventory = INVENTORY_DOCUMENT_IDS.map((_, index) => iconSignature(frame, {
    x: frame.width / 2 - 432 + index * 88, y: 937, width: 80, height: 80,
  }));
  const worker = await loadWorker();
  try {
    const overviewId = await readOverview(worker, ctx.canvas);
    let title = '';
    if (overviewId === null) {
      await worker.setParameters({ tessedit_char_whitelist: '' });
      const heading = crop(ctx.canvas, { x: slots[0].x - 4, y: 140, width: 412, height: 42 }, 3);
      title = (await worker.recognize(heading)).data.text.trim();
    }
    const entries = [];
    for (const slot of slots) {
      entries.push({
        documentId: matchDocument(iconSignature(frame, slot), inventory),
        count: await readCount(worker, quantityImage(ctx.canvas, slot)),
        preview: ctx.getImageData(slot.x, slot.y, slot.width, slot.height),
      });
    }
    return { overviewId, title, entries };
  } finally {
    await worker.terminate();
  }
}
