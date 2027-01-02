import { INVENTORY_DOCUMENT_IDS, type Reward } from './battlepass.ts';

export function readOverviewId(text: string, suffix = ''): number | null {
  const code = text.toUpperCase().replace(/\s/g, '');
  const match = code.match(/^OVERVIEW[-–—]?BP[-–—]?([0-9O]{3})$/);
  if (!match) return null;
  const digits = suffix.replace(/\s/g, '');
  return Number(/^\d{3}$/.test(digits) ? digits : match[1].replaceAll('O', '0'));
}

export function rewardCandidates(scan: { overviewId: number | null; title: string }, rewards: Reward[], cost: number) {
  if (scan.overviewId === null) return matchRewards(scan.title, rewards, cost);
  return rewards.filter((item) => item.id === scan.overviewId && item.cost === cost);
}

function normalizeName(name: string) {
  return name.toUpperCase().replace(/×/g, 'X').replace(/[^A-Z0-9]/g, '');
}

// Allow small OCR errors, but keep repeated crate and currency rewards ambiguous.
export function matchRewards(title: string, rewards: Reward[], cost?: number) {
  const input = normalizeName(title);
  if (input.length < 3) return [];
  const ranked = rewards.map((reward) => {
    const name = normalizeName(reward.name);
    let distances = Array.from({ length: name.length + 1 }, (_, i) => i);
    for (const char of input) {
      const next = [distances[0] + 1];
      for (let j = 0; j < name.length; j++) {
        next.push(Math.min(next[j] + 1, distances[j + 1] + 1, distances[j] + Number(char !== name[j])));
      }
      distances = next;
    }
    return { reward, distance: distances[name.length] };
  });
  const best = Math.min(...ranked.map((item) => item.distance));
  if (best > input.length * 0.26) return [];
  const matches = ranked.filter((item) => item.distance === best).map((item) => item.reward);
  if (matches.length < 2 || cost === undefined) return matches;
  const sameCost = matches.filter((item) => item.cost === cost);
  return sameCost.length ? sameCost : matches;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Print Screen may include both displays. Crop before scaling so the bottom
// inventory and the reward panel always share the same monitor's coordinates.
export function gameRegions(width: number, height: number): Box[] {
  const regions: Box[] = [];
  function add(w: number, h: number) {
    const ratio = w / h;
    if (w > width || h > height || ratio < 1.2 || ratio > 3.34) return;
    for (const x of new Set([0, width - w])) {
      for (const y of new Set([0, height - h])) {
        regions.push({ x, y, width: w, height: h });
      }
    }
  }

  if (width / height >= 2.4) {
    // Try the two edges first, including a 16:9 game beside a narrower display.
    const gameWidth = Math.round(height * 16 / 9);
    add(gameWidth, height);
    if (gameWidth * 2 !== width) add(Math.floor(width / 2), height);
  }
  if (width / height < 1.2) add(width, Math.floor(height / 2));
  add(width, height);
  return regions;
}

// Work in 1080p UI units. The claim prerequisite moves the document strip down,
// and a seventh or eighth document compresses the cells horizontally.
export function findSlots(frame: ImageData): Box[] {
  const { width, data } = frame;
  const left = width - 480;
  const dark = (x: number, y: number) => data[4 * (width * y + x) + 1] < 130;
  let best: Box[] = [];
  let bestScore = 0;
  for (let y = 205; y < 455; y++) {
    const cells: Box[] = [];
    let start = -1;
    let score = 0;
    for (let x = left - 6; x <= left + 412; x++) {
      // The gaps between slots show the light grey panel, even for bright icons.
      let ink = 0;
      for (let dy = 0; dy < 64; dy += 3) {
        if (dark(x, y + dy)) ink++;
      }
      const framed = (dark(x, y) || dark(x, y + 1)) && (dark(x, y + 63) || dark(x, y + 62));
      if ((ink >= 6 || framed) && x < left + 412) {
        if (start < 0) start = x;
        continue;
      }
      if (start < 0) continue;
      const size = x - start;
      if (size >= 42 && size <= 68) {
        for (let k = start; k < x; k++) {
          score += Number(dark(k, y)) + Number(dark(k, y + 63))
            + Number(dark(k, y + 1)) + Number(dark(k, y + 62))
            - 2 * Number(dark(k, y - 2)) - 2 * Number(dark(k, y + 65));
        }
        cells.push({ x: start, y, width: size, height: 64 });
      }
      start = -1;
    }
    if (cells.length && Math.abs(cells[0].x - left) <= 5 && score > bestScore && score > 45 * cells.length) {
      best = cells;
      bestScore = score;
    }
  }
  return best;
}

// Compare the top of each icon, omitting the fraction. Scale out the dark
// overlay on unavailable documents before comparing with the inventory.
export function iconSignature(frame: ImageData, box: Box) {
  const values: number[] = [];
  for (let y = 1; y < 12; y++) {
    for (let x = 1; x < 15; x++) {
      const px = box.x + Math.floor((x + 0.5) * box.width / 16);
      const py = box.y + Math.floor((y + 0.5) * box.height / 16);
      const offset = (py * frame.width + px) * 4;
      values.push(frame.data[offset], frame.data[offset + 1], frame.data[offset + 2]);
    }
  }
  const norm = Math.hypot(...values) || 1;
  return values.map((v) => v / norm);
}

export function matchDocument(icon: number[], references: number[][]) {
  const matches = references.map((reference, i) => ({
    id: INVENTORY_DOCUMENT_IDS[i],
    score: reference.reduce((sum, v, k) => sum + v * icon[k], 0),
  })).sort((a, b) => b.score - a.score);
  if (matches[0].score < 0.87 || matches[0].score - matches[1].score < 0.006) return null;
  return matches[0].id;
}

// Measure the artwork above the fraction so bright text cannot mask a dark cover.
// Work on a separate pixel buffer, leaving icon matching and OCR untouched.
export function enhancePreview({ data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>) {
  const artwork = data.slice(0, width * Math.floor(height * 0.7) * 4)
    .filter((_, i) => i % 4 !== 3).sort();
  const low = artwork[Math.floor(artwork.length * 0.02)];
  const high = artwork[Math.floor(artwork.length * 0.98)];
  if (high - low < 8 || high > 180) return;
  const gain = Math.min(4, 180 / (high - low));
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c++) data[i + c] = (data[i + c] - low) * gain + 20;
  }
}

export function readDenominator(text: string): number | null {
  const match = text.replace(/\s/g, '').match(/\/([1-9]\d?)$/);
  return match ? Number(match[1]) : null;
}
