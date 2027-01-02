import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { FolderOpen, ImagePlus, LoaderCircle, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { DOCUMENTS, type DocumentId, type DocumentRequirement, type Reward } from '@/lib/battlepass';
import { enhancePreview, rewardCandidates } from '@/lib/requirements-scan';
import { clipboardImage, latestScreenshot, pastedImage, pickScreenshots, type ScreenshotDirectory } from '@/lib/screenshot-input';

interface Entry {
  documentId: DocumentId | null;
  count: number | null;
  preview?: ImageData;
}

interface Props {
  rewards: Reward[];
  claimedIds: number[];
  configuredIds: number[];
  english: boolean;
  onApply: (reward: Reward, requirements: DocumentRequirement[]) => void;
}

function DocumentPreview({ pixels, brighten, index }: { pixels: ImageData; brighten: boolean; index: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    const image = brighten ? new ImageData(pixels.data.slice(), pixels.width, pixels.height) : pixels;
    if (brighten) enhancePreview(image);
    ctx.putImageData(image, 0, 0);
  }, [pixels, brighten]);

  return (
    <canvas
      ref={ref}
      aria-label={String(index + 1) + '번째 문서'}
      width={pixels.width}
      height={pixels.height}
      className="h-14 w-auto sm:h-16 [color-scheme:only_light] [forced-color-adjust:none]"
    />
  );
}

export default function ScreenshotImport({ rewards, claimedIds, configuredIds, english, onApply }: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [brighten, setBrighten] = useState(false);
  const [error, setError] = useState('');
  const [folder, setFolder] = useState<ScreenshotDirectory | null>(null);
  const lastFolderRead = useRef(0);
  const [scan, setScan] = useState<{ overviewId: number | null; title: string; entries: Entry[]; candidates: Reward[] } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [rewardId, setRewardId] = useState(0);
  const previewOpen = scan !== null;
  useEffect(() => {
    if (previewOpen) panel.current?.scrollIntoView({ block: 'start' });
  }, [previewOpen]);

  const reward = rewards.find((item) => item.id === rewardId);
  const entries = scan?.entries ?? [];
  const requirements = entries.flatMap(({ documentId, count }) =>
    documentId && count ? [{ documentId, count }] : [],
  );
  const total = requirements.reduce((sum, entry) => sum + entry.count, 0);
  const duplicate = new Set(requirements.map((entry) => entry.documentId)).size !== requirements.length;
  const valid = reward && !claimedIds.includes(reward.id) && !duplicate && entries.length === requirements.length
    && requirements.every(({ count }) => Number.isInteger(count) && count > 0) && total === reward.cost;

  async function read(source: () => Promise<Blob>) {
    if (busy) return;
    setBusy(true);
    setError('');
    panel.current?.scrollIntoView({ block: 'nearest' });
    try {
      const file = await source();
      setScan(null);
      const { readScreenshot } = await import('./readScreenshot');
      const result = await readScreenshot(file);
      const cost = result.entries.reduce((sum, entry) => sum + (entry.count ?? 0), 0);
      const candidates = rewardCandidates(result, rewards, cost);
      setShowAll(false);
      setRewardId(candidates.length === 1 ? candidates[0].id : 0);
      setScan({ ...result, candidates });
    } catch (err) {
      setError(err instanceof Error && err.name === 'Error' ? err.message : '이미지를 읽지 못했습니다. 전체 화면 PNG로 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleFolder() {
    if (folder) {
      setFolder(null);
      setError('');
      return;
    }
    if (!pickScreenshots) return;
    try {
      const selected = await pickScreenshots.call(window, { id: 'tarkov-screenshots', mode: 'read' });
      lastFolderRead.current = Date.now();
      setFolder(selected);
      setError('');
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setError('폴더 읽기 권한을 확인한 뒤 게임의 Screenshots 폴더를 선택하세요.');
      }
    }
  }

  const onPaste = useEffectEvent((image: File | null) => {
    void read(async () => {
      if (folder) {
        try {
          // Tarkov may save a new file while the clipboard still holds the previous capture.
          const latest = await latestScreenshot(folder);
          if (!image || latest.lastModified > lastFolderRead.current) {
            lastFolderRead.current = latest.lastModified;
            return latest;
          }
        } catch (err) {
          if (!image) {
            if (err instanceof DOMException) throw new Error('스크린샷 폴더를 다시 연결해 주세요.');
            throw err;
          }
        }
      }
      const blob = image ?? await clipboardImage();
      if (blob) return blob;
      throw new Error(pickScreenshots
        ? '클립보드에 이미지가 없습니다. 게임의 Screenshots 폴더를 연결하거나 Win+Shift+S로 전체 화면을 캡처하세요.'
        : '클립보드에 이미지가 없습니다. Win+Shift+S로 전체 화면을 캡처하거나 스크린샷 파일을 선택하세요.');
    });
  });
  useEffect(() => {
    let pending: number | undefined;
    const editable = (target: EventTarget | null) =>
      target instanceof Element && target.closest('input, textarea, [contenteditable=true]');
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || !(event.ctrlKey || event.metaKey)
        || event.code !== 'KeyV' || editable(event.target)) return;
      // An empty OS clipboard may suppress the paste event altogether.
      window.clearTimeout(pending);
      pending = window.setTimeout(() => onPaste(null), 250);
    };
    const paste = (event: ClipboardEvent) => {
      window.clearTimeout(pending);
      const image = pastedImage(event.clipboardData);
      if (!image && (editable(event.target) || event.defaultPrevented)) return;
      event.preventDefault();
      onPaste(image);
    };
    window.addEventListener('keydown', keydown);
    window.addEventListener('paste', paste);
    return () => {
      window.clearTimeout(pending);
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('paste', paste);
    };
  }, []);

  function update(index: number, change: Partial<Entry>) {
    setScan((current) => current && {
      ...current, entries: current.entries.map((entry, i) => i === index ? { ...entry, ...change } : entry),
    });
  }

  return (
    <div className="scroll-mt-36 border-b border-white/8 px-4 py-3 text-xs sm:px-5" ref={panel}>
      <div className="flex flex-wrap items-center gap-2">
        <input
          hidden type="file" ref={picker} accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void read(async () => file);
          }}
        />
        <Button variant="outline" size="sm" disabled={busy} className="rounded-sm border-[#c9a96a]/30 text-xs text-[#dec189]" onClick={() => picker.current?.click()}>
          {busy ? <LoaderCircle className="animate-spin" /> : <ImagePlus />}
          {busy ? '문서 인식 중…' : '스크린샷 불러오기'}
        </Button>
        {pickScreenshots && (
          <Button variant="outline" size="sm" disabled={busy} className="rounded-sm border-white/10 text-xs" onClick={toggleFolder}>
            <FolderOpen />{folder ? '폴더 연결 해제' : '스크린샷 폴더 연결'}
          </Button>
        )}
        <output className="text-[#a3a69b]">
          {busy ? '이 브라우저에서 이미지를 분석하고 있습니다.' : folder
            ? 'Ctrl+V로 새 캡처를 먼저 읽습니다. 새 파일이 없으면 붙여넣은 이미지를 사용합니다.'
            : '게임 창에서 Alt+PrtSc로 캡처한 뒤 여기에 Ctrl+V로 붙여넣으세요.'}
        </output>
      </div>
      {error && <p role="alert" className="mt-2 text-[#dfad7d]">{error}</p>}
      {scan && !busy && (
        <div className="mt-3 space-y-3 rounded-sm border border-[#c9a96a]/25 bg-[#10120f] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="break-words text-[#d8d7ce]">
              {scan.overviewId !== null
                ? `인식한 보상 코드 · OVERVIEW-BP-${String(scan.overviewId).padStart(3, '0')}`
                : `인식한 보상명 · ${scan.title || '직접 선택해 주세요'}`}
            </p>
            {scan.candidates.length > 1 && (
              <Button size="sm" variant="ghost" className="h-7 text-xs text-[#dec189]" onClick={() => {
                if (showAll && !scan.candidates.some((item) => item.id === rewardId)) setRewardId(0);
                setShowAll(!showAll);
              }}>
                {showAll ? '후보만 보기' : '전체 보상 보기'}
              </Button>
            )}
          </div>
          {scan.overviewId !== null && !scan.candidates.length && (
            <p className="text-[#dfad7d]">현재 시즌에 해당 번호가 없거나 요구량 합계가 다릅니다. 보상과 수량을 직접 확인해 주세요.</p>
          )}
          <NativeSelect aria-label="요구 문서를 적용할 보상" className="w-full" value={rewardId} onChange={(e) => setRewardId(Number(e.target.value))}>
            <NativeSelectOption value={0}>보상 확인 필요 · 페이지와 레벨을 선택하세요</NativeSelectOption>
            {(scan.candidates.length > 1 && !showAll ? scan.candidates : rewards).map((item) => (
              <NativeSelectOption key={item.id} value={item.id} disabled={claimedIds.includes(item.id)}>
                {item.page}페이지 · LV.{item.id} · {item.name} ({item.cost}개){claimedIds.includes(item.id) ? ' · 수령 완료' : ''}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[#aaafa3]">
              아이콘과 ‘/’ 뒤의 요구량을 확인해 주세요.
              {reward && configuredIds.includes(reward.id) && ' 적용하면 이 보상의 기존 설정을 교체합니다.'}
              {reward && claimedIds.includes(reward.id) && ' 이미 수령한 보상입니다.'}
            </p>
            <label className="flex cursor-pointer items-center gap-1.5 text-[#dec189]">
              <input type="checkbox" checked={brighten} onChange={(e) => setBrighten(e.target.checked)} className="accent-[#c9a96a]" />
              어두운 아이콘 밝게
            </label>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] gap-2">
            {entries.map((entry, i) => (
              <div key={i} className="flex min-w-0 flex-wrap items-center gap-1 rounded-sm bg-white/4 p-1.5 sm:gap-2 sm:p-2">
                {entry.preview && <DocumentPreview pixels={entry.preview} brighten={brighten} index={i} />}
                <NativeSelect
                  aria-label={String(i + 1) + '번째 문서 종류'}
                  className="min-w-24 flex-1"
                  value={entry.documentId ?? ''}
                  onChange={(e) => update(i, { documentId: DOCUMENTS.find((doc) => doc.id === e.target.value)?.id ?? null })}
                >
                  <NativeSelectOption value="">종류 선택</NativeSelectOption>
                  {DOCUMENTS.map((doc) => <NativeSelectOption value={doc.id} key={doc.id}>{english ? doc.englishLabel : doc.label}</NativeSelectOption>)}
                </NativeSelect>
                <Input
                  aria-label={String(i + 1) + '번째 요구량'}
                  className="w-14 px-1 text-center font-mono"
                  type="number" min={1} max={reward?.cost} value={entry.count ?? ''}
                  onChange={(e) => update(i, { count: e.target.valueAsNumber || null })}
                />
                <Button
                  aria-label={String(i + 1) + '번째 칸 삭제'} variant="ghost" size="icon-sm"
                  onClick={() => setScan({ ...scan, entries: entries.filter((_, j) => j !== i) })}
                >
                  <X />
                </Button>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm" variant="outline" disabled={entries.length >= DOCUMENTS.length}
              onClick={() => setScan({ ...scan, entries: [...entries, { documentId: null, count: null }] })}
            >
              <Plus />문서 추가
            </Button>
            <output className="ml-auto text-[#d9bf8a]">
              {duplicate ? '중복 문서 확인' : requirements.length < entries.length ? '종류와 수량 확인' : ''}
              {' '}합계 {total} / {reward?.cost ?? '–'}
            </output>
            <Button size="sm" variant="ghost" onClick={() => setScan(null)}>취소</Button>
            <Button size="sm" disabled={!valid} onClick={() => {
              if (!valid) return;
              onApply(reward, requirements);
              setScan(null);
            }}>요구량 적용</Button>
          </div>
        </div>
      )}
    </div>
  );
}
