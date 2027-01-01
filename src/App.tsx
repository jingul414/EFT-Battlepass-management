import { useEffect, useMemo, useState } from 'react';
import {
  Activity, Check, ChevronLeft, ChevronRight, CircleAlert, FileQuestion,
  FileText, Languages, ListChecks, LockKeyhole, MapPinned, Minus, Plus, RotateCcw,
  Target,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Progress } from '@/components/ui/progress';
import ScreenshotImport from './ScreenshotImport';
import {
  DOCUMENTS, INVENTORY_DOCUMENT_IDS, MODE_LABELS, SEASONS, type Season,
  type DocumentId, type DocumentRequirement, type GameMode, type Reward,
  type TrackerState, canAffordReward, daysUntilSeasonEnd, getFrontierPage,
  getInitialState, getPageDeficits, getRewardDeficits, getSelectedRequirementTotals, isPageUnlocked,
  isRewardConfigured, normalizeState, recommendMap, remainingCost,
  requirementTotal, rewardsForPage,
} from '@/lib/battlepass';

const SEASON_STORAGE_KEY = 'eft-battlepass-season';
const TRACKER_KEYS = { 1: 'eft-battlepass-tracker-v1', 2: 'eft-battlepass-tracker-v1-season-2' };
type SeasonId = keyof typeof SEASONS;
const LANGUAGE_STORAGE_KEY = 'eft-battlepass-document-language';

type DocumentLanguage = 'ko' | 'en';

function readStoredLanguage(): DocumentLanguage {
  if (typeof window === 'undefined') return 'ko';
  return window.localStorage.getItem(LANGUAGE_STORAGE_KEY) === 'en' ? 'en' : 'ko';
}

function documentName(document: (typeof DOCUMENTS)[number], language: DocumentLanguage): string {
  return language === 'ko' ? document.label : document.englishLabel;
}

function readStoredState(storageKey: string, season: Season): TrackerState {
  if (typeof window === 'undefined') return getInitialState();
  try {
    const value = window.localStorage.getItem(storageKey);
    return value ? normalizeState(JSON.parse(value) as Partial<TrackerState>, new Date(), season) : getInitialState();
  } catch {
    return getInitialState();
  }
}

function clampCount(value: number): number {
  return Math.max(0, Math.min(999, Math.floor(Number.isFinite(value) ? value : 0)));
}

type RewardStatus = 'claimed' | 'locked' | 'unconfigured' | 'ready' | 'short';

function rewardStatus(reward: Reward, state: TrackerState, pageUnlocked: boolean): RewardStatus {
  if (state.claimedIds.includes(reward.id)) return 'claimed';
  if (!pageUnlocked) return 'locked';
  if (!isRewardConfigured(reward, state)) return 'unconfigured';
  return canAffordReward(reward, state) ? 'ready' : 'short';
}

const statusCopy: Record<RewardStatus, string> = {
  claimed: '수령 완료', locked: '페이지 잠김', unconfigured: '문서 설정 필요',
  ready: '완료 가능', short: '문서 부족',
};

export default function App() {
  const [seasonId, setSeasonId] = useState<SeasonId>(() => {
    const stored = window.localStorage.getItem(SEASON_STORAGE_KEY);
    if (stored === '1') return 1;
    if (stored === '2') return 2;
    return window.localStorage.getItem(TRACKER_KEYS[1]) ? 1 : 2;
  });

  return <Tracker key={seasonId} seasonId={seasonId} onSeasonChange={setSeasonId} />;
}

function Tracker({ seasonId, onSeasonChange }: { seasonId: SeasonId; onSeasonChange: (id: SeasonId) => void }) {
  const season = SEASONS[seasonId];
  const { rewards, maps } = season;
  const pageCount = season.claimsToAdvance.length + 1;
  const [state, setState] = useState(() => readStoredState(TRACKER_KEYS[seasonId], season));
  const [selectedPage, setSelectedPage] = useState(() => getFrontierPage(state.claimedIds, season));
  const [editingRewardId, setEditingRewardId] = useState<number | null>(null);
  const [documentLanguage, setDocumentLanguage] = useState<DocumentLanguage>(readStoredLanguage);
  const [notice, setNotice] = useState('변경 사항은 이 브라우저에 자동 저장됩니다.');

  useEffect(() => {
    document.title = `${season.name} · BattlePass Operations`;
    window.localStorage.setItem(SEASON_STORAGE_KEY, String(seasonId));
    window.localStorage.setItem(TRACKER_KEYS[seasonId], JSON.stringify(state));
  }, [seasonId, season.name, state]);

  useEffect(() => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, documentLanguage);
  }, [documentLanguage]);

  const claimedSet = useMemo(() => new Set(state.claimedIds), [state.claimedIds]);
  const claimedCount = state.claimedIds.length;
  const frontierPage = getFrontierPage(state.claimedIds, season);
  const selectedRewards = rewardsForPage(selectedPage, rewards);
  const selectedRewardSet = useMemo(() => new Set(state.selectedRewardIds), [state.selectedRewardIds]);
  const selectedPageUnlocked = isPageUnlocked(selectedPage, state.claimedIds, season);
  const selectedClaimedCount = selectedRewards.filter((reward) => claimedSet.has(reward.id)).length;
  const selectedOnPageCount = selectedRewards.filter((reward) => selectedRewardSet.has(reward.id)).length;
  const allOnPageSelected = selectedOnPageCount === selectedRewards.length;
  const allRewardsSelected = state.selectedRewardIds.length === rewards.length;
  const selectedRequirementTotals = useMemo(
    () => getSelectedRequirementTotals(state.selectedRewardIds, state.requirements, rewards),
    [state.selectedRewardIds, state.requirements, rewards],
  );
  const selectedRequirementTotal = Object.values(selectedRequirementTotals)
    .reduce((sum, count) => sum + count, 0);
  const selectedExpectedTotal = rewards.reduce(
    (sum, reward) => sum + (selectedRewardSet.has(reward.id) ? reward.cost : 0),
    0,
  );
  const selectedUnconfiguredCount = rewards.filter(
    (reward) => selectedRewardSet.has(reward.id) && !isRewardConfigured(reward, state),
  ).length;
  const costRemaining = remainingCost(state.claimedIds, rewards);
  const daysRemaining = daysUntilSeasonEnd(new Date(), season.end);
  const dailyTarget = Math.ceil(costRemaining / Math.max(1, daysRemaining + 1));
  const dailyLimit = season.limits[state.mode];
  const dailyRemaining = Math.max(0, dailyLimit - state.dailyCollected);
  const deficits = useMemo(() => getPageDeficits(frontierPage, state, rewards), [frontierPage, state, rewards]);
  const mapRecommendation = useMemo(
    () => recommendMap(deficits, state.excludedMaps, maps),
    [deficits, state.excludedMaps, maps],
  );
  const deficitTotal = Object.values(deficits).reduce((sum, count) => sum + (count ?? 0), 0);
  const configuredOnFrontier = rewardsForPage(frontierPage, rewards).some(
    (reward) => !claimedSet.has(reward.id) && (state.requirements[reward.id]?.length ?? 0) > 0,
  );

  const updateInventory = (id: DocumentId, value: number) => {
    setState((current) => ({ ...current, inventory: { ...current.inventory, [id]: clampCount(value) } }));
  };

  const setRequirements = (rewardId: number, requirements: DocumentRequirement[]) => {
    setState((current) => ({ ...current, requirements: { ...current.requirements, [rewardId]: requirements } }));
  };

  const toggleExcludedMap = (mapName: string) => {
    setState((current) => ({
      ...current,
      excludedMaps: current.excludedMaps.includes(mapName)
        ? current.excludedMaps.filter((name) => name !== mapName)
        : [...current.excludedMaps, mapName],
    }));
  };

  const toggleRewardSelection = (rewardId: number) => {
    setState((current) => ({
      ...current,
      selectedRewardIds: current.selectedRewardIds.includes(rewardId)
        ? current.selectedRewardIds.filter((id) => id !== rewardId)
        : [...current.selectedRewardIds, rewardId].sort((a, b) => a - b),
    }));
  };

  const togglePageSelection = () => {
    const pageIds = new Set(selectedRewards.map((reward) => reward.id));
    setState((current) => ({
      ...current,
      selectedRewardIds: allOnPageSelected
        ? current.selectedRewardIds.filter((id) => !pageIds.has(id))
        : [...new Set([...current.selectedRewardIds, ...pageIds])].sort((a, b) => a - b),
    }));
  };

  const toggleAllSelection = () => {
    setState((current) => ({
      ...current,
      selectedRewardIds: allRewardsSelected ? [] : rewards.map((reward) => reward.id),
    }));
  };

  const toggleClaim = (reward: Reward) => {
    const requirements = state.requirements[reward.id] ?? [];
    const alreadyClaimed = claimedSet.has(reward.id);
    if (requirements.length === 0) return;
    if (alreadyClaimed) {
      if (state.manualClaimedIds.includes(reward.id)) return;
      setState((current) => ({
        ...current,
        inventory: requirements.reduce(
          (inventory, requirement) => ({
            ...inventory,
            [requirement.documentId]: inventory[requirement.documentId] + requirement.count,
          }),
          { ...current.inventory },
        ),
        claimedIds: current.claimedIds.filter((id) => id !== reward.id),
        manualClaimedIds: current.manualClaimedIds.filter((id) => id !== reward.id),
      }));
      setNotice(`LV.${reward.id} 수령을 취소하고 문서 ${reward.cost}개를 복원했습니다.`);
      return;
    }
    if (!isPageUnlocked(reward.page, state.claimedIds, season) || !canAffordReward(reward, state)) return;
    setState((current) => ({
      ...current,
      inventory: requirements.reduce(
        (inventory, requirement) => ({
          ...inventory,
          [requirement.documentId]: inventory[requirement.documentId] - requirement.count,
        }),
        { ...current.inventory },
      ),
      claimedIds: [...current.claimedIds, reward.id].sort((a, b) => a - b),
      manualClaimedIds: current.manualClaimedIds.filter((id) => id !== reward.id),
    }));
    setNotice(`LV.${reward.id} ${reward.name} 보상을 수령 처리했습니다.`);
  };

  const toggleManualClaim = (reward: Reward) => {
    const manuallyClaimed = state.manualClaimedIds.includes(reward.id);
    setState((current) => ({
      ...current,
      claimedIds: manuallyClaimed
        ? current.claimedIds.filter((id) => id !== reward.id)
        : [...current.claimedIds, reward.id].sort((a, b) => a - b),
      manualClaimedIds: manuallyClaimed
        ? current.manualClaimedIds.filter((id) => id !== reward.id)
        : [...current.manualClaimedIds, reward.id].sort((a, b) => a - b),
    }));
    setNotice(manuallyClaimed
      ? `LV.${reward.id} 수동 완료를 취소했습니다. 문서 재고는 변경하지 않았습니다.`
      : `LV.${reward.id} ${reward.name} 보상을 수동 완료했습니다. 문서 재고는 변경하지 않았습니다.`);
  };

  const changePage = (page: number) => {
    if (page !== selectedPage) {
      setEditingRewardId(null);
      setSelectedPage(page);
    }
  };

  const resetAll = () => {
    if (!window.confirm('현재 시즌의 모든 재고와 보상 진행 기록을 초기화할까요?')) return;
    setState(getInitialState());
    setEditingRewardId(null);
    setSelectedPage(1);
    setNotice('모든 진행 기록을 초기화했습니다.');
  };

  const progressionNeed = Math.max(0, (season.claimsToAdvance[selectedPage - 1] ?? 0) - selectedClaimedCount);

  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-white/8 bg-[#0f110e]/94 py-3 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1760px] flex-wrap items-center justify-between gap-2 px-4 lg:px-6 2xl:px-8">
          <h1>
            <img
              src={seasonId === 1 ? './kord-breach.png' : './untar-control.png'}
              alt={`Season ${seasonId} ${season.name}`}
              className="h-12 w-auto sm:h-16"
            />
          </h1>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2 sm:gap-5">
            <span className="hidden text-xs text-[#a9ada2] md:block">시즌 종료까지 {daysRemaining}일</span>
            <Button
              aria-label={documentLanguage === 'ko' ? '문서 이름을 영어로 변경' : '문서 이름을 한국어로 변경'}
              className="h-8 rounded-sm border-white/10 px-2 text-xs text-[#b8bcb2]"
              variant="outline"
              onClick={() => setDocumentLanguage((current) => current === 'ko' ? 'en' : 'ko')}
            >
              <Languages /><span className="hidden sm:inline">문서명 ·</span>{documentLanguage === 'ko' ? '한국어' : 'English'}
            </Button>
            <div className="flex items-center gap-2 rounded-sm border border-[#c9a96a]/25 bg-[#c9a96a]/8 px-2.5 py-1.5">
              <NativeSelect aria-label="게임 모드" className="w-[92px] border-0" size="sm" value={state.mode} onChange={(event) => setState((current) => ({ ...current, mode: event.target.value as GameMode }))}>
                {Object.entries(MODE_LABELS).map(([id, label]) => <NativeSelectOption key={id} value={id}>{label}</NativeSelectOption>)}
              </NativeSelect>
              <span className="font-mono text-xs text-[#dec189]">{state.dailyCollected}/{dailyLimit}</span>
            </div>
            <NativeSelect
              aria-label="시즌 선택"
              className="text-[#dec189]"
              size="sm"
              value={seasonId}
              onChange={(event) => onSeasonChange(event.target.value === '1' ? 1 : 2)}
            >
              <NativeSelectOption value="1">시즌 1</NativeSelectOption>
              <NativeSelectOption value="2">시즌 2</NativeSelectOption>
            </NativeSelect>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-[1760px] gap-5 px-4 py-5 lg:grid-cols-[280px_minmax(0,1fr)_320px] lg:px-6 2xl:gap-6 2xl:px-8">
        <aside className="space-y-5">
          <section className="panel p-4">
            <div className="mb-4 flex items-center justify-between">
              <div><p className="eyebrow">INVENTORY</p><h2 className="section-title">문서 보유량</h2></div><FileText className="size-4 text-[#9b9f94]" />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-1">
              {INVENTORY_DOCUMENT_IDS.map((id) => DOCUMENTS.find((document) => document.id === id)!).map((document) => (
                <div key={document.id} className="inventory-row group relative hover:z-20 focus-within:z-20">
                  <div className="flex min-w-0 items-center gap-2"><span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: document.color }} /><span className="min-w-0 text-xs leading-4 text-[#c7c9c1]">{documentName(document, documentLanguage)}</span></div>
                  <div className="flex items-center gap-1">
                    <Button aria-label={`${documentName(document, documentLanguage)} 1개 감소`} className="inventory-step" size="icon-xs" variant="ghost" onClick={() => updateInventory(document.id, state.inventory[document.id] - 1)}><Minus /></Button>
                    <Input aria-label={`${documentName(document, documentLanguage)} 수량`} className="h-7 w-11 rounded-sm border-white/8 px-1 text-center font-mono text-xs" inputMode="numeric" min={0} type="number" value={state.inventory[document.id]} onChange={(event) => updateInventory(document.id, Number(event.target.value))} />
                    <Button aria-label={`${documentName(document, documentLanguage)} 1개 증가`} className="inventory-step" size="icon-xs" variant="ghost" onClick={() => updateInventory(document.id, state.inventory[document.id] + 1)}><Plus /></Button>
                  </div>
                  <div className="pointer-events-none absolute left-2 top-[calc(100%+0.35rem)] z-30 hidden min-w-max rounded-sm border border-[#c9a96a]/25 bg-[#191c17] px-3 py-2 shadow-xl group-hover:block group-focus-within:block" role="tooltip">
                    <p className="text-xs font-medium text-[#e2e1d9]">{document.label}</p>
                    <p className="mt-0.5 font-mono text-[10px] text-[#92988d]">{document.englishLabel}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-3 flex items-center justify-between rounded-sm border border-[#c9a96a]/22 bg-[#c9a96a]/7 px-3 py-2.5">
              <span className="text-sm text-[#d7c291]">{documentLanguage === 'ko' ? '기밀 문서' : 'Classified'}</span>
              <Input aria-label={`${documentLanguage === 'ko' ? '기밀 문서' : 'Classified'} 수량`} className="h-7 w-14 rounded-sm border-[#c9a96a]/20 text-center font-mono text-[#ecd296]" min={0} type="number" value={state.classified} onChange={(event) => setState((current) => ({ ...current, classified: clampCount(Number(event.target.value)) }))} />
            </div>
            <p className="mt-2 text-[11px] leading-4 text-[#676c63]">기밀 문서는 자동으로 소비하지 않습니다.</p>
          </section>

          <section className="panel p-4">
            <div className="mb-3 flex items-center gap-2"><Target className="size-4 text-[#c9a96a]" /><p className="eyebrow">DAILY LIMIT</p></div>
            <label className="mb-2 block text-xs text-[#9da297]" htmlFor="daily-collected">오늘 획득한 문서</label>
            <Input id="daily-collected" className="h-9 rounded-sm border-white/10 font-mono" min={0} type="number" value={state.dailyCollected} onChange={(event) => setState((current) => ({ ...current, dailyCollected: clampCount(Number(event.target.value)) }))} />
            <div className="mt-3 flex justify-between text-xs text-[#858b80]"><span>추가 획득 가능</span><strong className="font-mono text-[#d5d7ce]">{dailyRemaining}</strong></div>
            {state.dailyCollected > dailyLimit && <p className="mt-2 flex items-center gap-1 text-[11px] text-[#d7a06b]"><CircleAlert className="size-3" />선택 모드의 일일 한도를 초과했습니다.</p>}
          </section>
        </aside>

        <section className="min-w-0 space-y-5">
          <section className="panel grid gap-5 p-5 sm:grid-cols-[1fr_auto] sm:items-end">
            <div>
              <div className="mb-2 flex items-center gap-2"><Activity className="size-4 text-[#c9a96a]" /><p className="eyebrow">SEASON PROGRESS</p></div>
              <div className="flex items-end gap-3"><strong className="text-4xl font-semibold tracking-[-0.05em] text-[#f2f0e8]">{claimedCount}</strong><span className="pb-1 text-sm text-[#858a80]">/ {rewards.length} 보상</span></div>
              <Progress aria-label="전체 보상 진행률" className="mt-4 [&_[data-slot=progress-indicator]]:bg-[#c9a96a] [&_[data-slot=progress-track]]:h-1.5 [&_[data-slot=progress-track]]:bg-white/8" value={(claimedCount / rewards.length) * 100} />
            </div>
            <div className="grid grid-cols-3 gap-4 sm:text-right"><Stat label="CURRENT PAGE" value={`${frontierPage}/${pageCount}`} /><Stat label="REMAINING" value={String(costRemaining)} /><Stat label="DAILY TARGET" value={String(dailyTarget)} /></div>
          </section>

          <nav aria-label="배틀패스 페이지" className="panel flex items-center gap-1 overflow-x-auto p-2">
            {Array.from({ length: pageCount }, (_, index) => index + 1).map((page) => {
              const unlocked = isPageUnlocked(page, state.claimedIds, season);
              const complete = rewardsForPage(page, rewards).every((reward) => claimedSet.has(reward.id));
              return <button key={page} aria-current={selectedPage === page ? 'page' : undefined} className={`page-tab ${selectedPage === page ? 'page-tab-active' : ''}`} type="button" onClick={() => changePage(page)}>{complete ? <Check className="size-3" /> : !unlocked ? <LockKeyhole className="size-3" /> : null}{String(page).padStart(2, '0')}</button>;
            })}
          </nav>

          <section className="panel overflow-hidden">
            <ScreenshotImport
              rewards={rewards}
              claimedIds={state.claimedIds}
              configuredIds={rewards.filter((reward) => state.requirements[reward.id]?.length).map((reward) => reward.id)}
              english={documentLanguage === 'en'}
              onApply={(reward, requirements) => {
                setRequirements(reward.id, requirements);
                changePage(reward.page);
                setEditingRewardId(reward.id);
                setNotice(`LV.${reward.id} ${reward.name} 요구 문서를 저장했습니다.`);
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 px-5 py-4">
              <div><p className="eyebrow">PAGE {String(selectedPage).padStart(2, '0')} {selectedPage === frontierPage ? '· FRONTIER' : ''}</p><h2 className="section-title">보상 및 요구 문서 설정</h2></div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <span className="font-mono text-[11px] text-[#8d9187]">{selectedOnPageCount} SELECTED · {selectedClaimedCount}/{selectedRewards.length} CLAIMED</span>
                <Button className="h-7 rounded-sm border-white/10 px-2 text-[10px] text-[#aeb2a8]" variant="outline" onClick={togglePageSelection}>{allOnPageSelected ? '페이지 해제' : '페이지 전체'}</Button>
                <Button className="h-7 rounded-sm border-[#c9a96a]/25 px-2 text-[10px] text-[#d1ba8a]" variant="outline" onClick={toggleAllSelection}>{allRewardsSelected ? '전체 해제' : '전체 선택'}</Button>
              </div>
            </div>
            {!selectedPageUnlocked && <div className="flex items-center gap-2 border-b border-[#d1a35d]/16 bg-[#d1a35d]/6 px-5 py-3 text-xs text-[#c4ad7c]"><LockKeyhole className="size-3.5" />앞 페이지의 해금 조건을 먼저 충족해야 합니다. 요구 문서는 미리 설정할 수 있습니다.</div>}
            <div className="divide-y divide-white/7">
              {selectedRewards.map((reward) => (
                <RewardRow
                  key={reward.id}
                  reward={reward}
                  state={state}
                  status={rewardStatus(reward, state, selectedPageUnlocked)}
                  selected={selectedRewardSet.has(reward.id)}
                  documentLanguage={documentLanguage}
                  quickEditorOpen={editingRewardId === reward.id}
                  onToggleEditor={() => setEditingRewardId(editingRewardId === reward.id ? null : reward.id)}
                  onRequirementsChange={setRequirements}
                  onToggleSelection={toggleRewardSelection}
                  onToggleClaim={toggleClaim}
                  onToggleManualClaim={toggleManualClaim}
                />
              ))}
            </div>
          </section>
          <output aria-live="polite" className="block rounded-sm border border-white/7 bg-white/[0.02] px-4 py-3 text-xs text-[#7f857a]">{notice}</output>
        </section>

        <aside className="space-y-5">
          <section className="panel p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="mb-1 flex items-center gap-2"><ListChecks className="size-4 text-[#c9a96a]" /><p className="eyebrow">SELECTED TOTALS</p></div>
                <h2 className="section-title">선택 보상 요구량</h2>
              </div>
              <strong className="font-mono text-xl text-[#e4c98f]">{state.selectedRewardIds.length}</strong>
            </div>
            {state.selectedRewardIds.length === 0 ? (
              <p className="mt-4 text-sm leading-6 text-[#858b80]">보상 왼쪽의 선택 버튼을 누르면 여러 페이지의 요구 문서를 합산합니다.</p>
            ) : (
              <>
                <div className="mt-4 space-y-1.5 border-y border-white/8 py-3">
                  {INVENTORY_DOCUMENT_IDS.map((id) => DOCUMENTS.find((document) => document.id === id)!).map((document) => (
                    <div key={document.id} className="flex items-center justify-between gap-3 text-xs">
                      <span className="flex min-w-0 items-center gap-2 text-[#aeb2a7]"><span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: document.color }} /><span className="truncate">{documentName(document, documentLanguage)}</span></span>
                      <strong className={`font-mono ${selectedRequirementTotals[document.id] > 0 ? 'text-[#e2e3dc]' : 'text-[#555b52]'}`}>{selectedRequirementTotals[document.id]}</strong>
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex items-center justify-between text-xs text-[#878d82]"><span>입력된 요구량</span><strong className="font-mono text-[#d6bd87]">{selectedRequirementTotal} / {selectedExpectedTotal}</strong></div>
                {selectedUnconfiguredCount > 0 && <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-5 text-[#c38f67]"><CircleAlert className="mt-0.5 size-3 shrink-0" />요구 문서 미설정 보상 {selectedUnconfiguredCount}개가 있어 합계가 불완전합니다.</p>}
                <Button className="mt-4 h-8 w-full rounded-sm border-white/9 text-xs text-[#969c91]" variant="outline" onClick={() => setState((current) => ({ ...current, selectedRewardIds: [] }))}>선택 모두 해제</Button>
              </>
            )}
          </section>

          <section className="panel p-5">
            <div className="mb-4 flex items-center gap-2"><MapPinned className="size-4 text-[#c9a96a]" /><p className="eyebrow">NEXT DEPLOYMENT</p></div>
            {mapRecommendation ? <>
              <h2 className="text-2xl font-semibold tracking-tight text-[#f0eee6]">{mapRecommendation.name}</h2>
              <p className="mt-2 text-sm leading-6 text-[#8e9388]">현재 최전선 Page {frontierPage}에서 부족한 문서를 가장 많이 충족하는 맵입니다.</p>
              <div className="mt-5 space-y-2">{mapRecommendation.covered.map((id) => { const document = DOCUMENTS.find((item) => item.id === id)!; return <div key={id} className="flex justify-between text-xs text-[#aeb2a7]"><span className="flex items-center gap-2"><span className="size-1.5 rounded-full" style={{ backgroundColor: document.color }} />{documentName(document, documentLanguage)}</span><span className="font-mono">-{deficits[id]}</span></div>; })}</div>
            </> : <div className="py-2"><FileQuestion className="mb-3 size-6 text-[#777d72]" /><h2 className="section-title">{deficitTotal > 0 ? '추천 가능한 맵이 없습니다' : configuredOnFrontier ? '지금 받을 보상을 확인하세요' : '요구 문서를 설정하세요'}</h2><p className="mt-2 text-sm leading-6 text-[#858b80]">{deficitTotal > 0 ? '부족한 문서를 획득할 수 있는 맵이 모두 제외되었습니다. 제외 목록을 조정하세요.' : configuredOnFrontier ? '설정된 최전선 보상에는 현재 계산할 문서 부족분이 없습니다.' : `Page ${frontierPage} 보상의 요구 문서를 선택하면 파밍 맵을 추천합니다.`}</p></div>}

            <div className="mt-5 border-t border-white/8 pt-4">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div>
                  <p className="eyebrow">EXCLUDED MAPS</p>
                  <p className="mt-1 text-sm leading-6 text-[#8e9388]">추천에서 제외할 맵을 선택하세요.</p>
                </div>
                {state.excludedMaps.length > 0 && (
                  <Button className="h-7 px-2 text-[10px] text-[#9ba095]" variant="ghost" onClick={() => setState((current) => ({ ...current, excludedMaps: [] }))}>모두 해제</Button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {maps.map((map) => {
                  const excluded = state.excludedMaps.includes(map.name);
                  return (
                    <button
                      key={map.name}
                      aria-pressed={excluded}
                      className={`rounded-sm border px-2 py-1.5 text-[10px] transition-colors ${excluded ? 'border-[#c97962]/35 bg-[#c97962]/10 text-[#cf9a8a] line-through' : 'border-white/8 bg-white/[0.025] text-[#92988d] hover:border-white/15 hover:text-[#c5c8bf]'}`}
                      type="button"
                      onClick={() => toggleExcludedMap(map.name)}
                    >
                      {map.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="panel p-5">
            <p className="eyebrow">PAGE ACCESS</p>
            <h2 className="section-title mt-1">{selectedPageUnlocked ? (selectedPage === pageCount ? '최종 페이지' : progressionNeed === 0 ? '다음 페이지 개방 가능' : '다음 페이지 진행 조건') : '현재 페이지 잠김'}</h2>
            <p className="mt-3 text-sm leading-6 text-[#8d9287]">{selectedPageUnlocked ? selectedPage === pageCount ? '모든 최종 보상을 완료하면 시즌 트랙이 끝납니다.' : progressionNeed === 0 ? `Page ${selectedPage + 1}가 개방되었습니다.` : `Page ${selectedPage + 1}를 열려면 이 페이지에서 보상 ${progressionNeed}개를 더 수령하세요.` : `Page ${selectedPage - 1}까지의 진행 조건을 먼저 충족하세요.`}</p>
            <div className="mt-4 flex items-center justify-between border-t border-white/8 pt-4 text-xs text-[#c5c8be]">
              <Button className="h-7 px-0 text-xs text-[#c5c8be]" variant="ghost" onClick={() => changePage(Math.max(1, selectedPage - 1))}><ChevronLeft />이전</Button>
              <Button className="h-7 px-0 text-xs text-[#c5c8be]" disabled={selectedPage === pageCount} variant="ghost" onClick={() => changePage(Math.min(pageCount, selectedPage + 1))}>다음<ChevronRight /></Button>
            </div>
          </section>

          <section className="panel p-5">
            <p className="eyebrow">COMPLETION FORECAST</p>
            <div className="mt-3 grid grid-cols-2 gap-3"><Stat label="DAYS LEFT" value={String(daysRemaining)} /><Stat label="TOTAL COST" value={String(remainingCost([], rewards))} /></div>
            <p className="mt-4 text-xs leading-5 text-[#777d73]">모든 남은 보상을 기준으로 하루 평균 {dailyTarget}개가 필요합니다. 문서 종류와 5:1 교환 손실은 별도입니다.</p>
          </section>
          <Button className="w-full justify-center border-white/8 text-[#8f9589]" variant="outline" onClick={resetAll}><RotateCcw />현재 시즌 기록 초기화</Button>
        </aside>
      </div>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div><p className="eyebrow">{label}</p><strong className="font-mono text-lg text-[#e4e2da] sm:text-xl">{value}</strong></div>;
}

function RewardRow({ reward, state, status, selected, documentLanguage, quickEditorOpen, onToggleEditor, onRequirementsChange, onToggleSelection, onToggleClaim, onToggleManualClaim }: {
  reward: Reward;
  state: TrackerState;
  status: RewardStatus;
  selected: boolean;
  documentLanguage: DocumentLanguage;
  quickEditorOpen: boolean;
  onToggleEditor: () => void;
  onRequirementsChange: (rewardId: number, requirements: DocumentRequirement[]) => void;
  onToggleSelection: (rewardId: number) => void;
  onToggleClaim: (reward: Reward) => void;
  onToggleManualClaim: (reward: Reward) => void;
}) {
  const requirements = state.requirements[reward.id] ?? [];
  const total = requirementTotal(requirements);
  const deficits = getRewardDeficits(reward, state);
  const manuallyClaimed = state.manualClaimedIds.includes(reward.id);

  const documentCount = (documentId: DocumentId) => (
    requirements.find((requirement) => requirement.documentId === documentId)?.count ?? 0
  );

  const setDocumentCount = (documentId: DocumentId, value: number) => {
    const counts = new Map(requirements.map((requirement) => [requirement.documentId, requirement.count]));
    counts.set(documentId, Math.min(reward.cost, clampCount(value)));
    onRequirementsChange(reward.id, DOCUMENTS.flatMap((document) => {
      const count = counts.get(document.id) ?? 0;
      return count > 0 ? [{ documentId: document.id, count }] : [];
    }));
  };

  const fillRemaining = (documentId: DocumentId) => {
    const otherTotal = requirements.reduce(
      (sum, requirement) => sum + (requirement.documentId === documentId ? 0 : requirement.count),
      0,
    );
    setDocumentCount(documentId, Math.max(0, reward.cost - otherTotal));
  };

  return (
    <article className={`reward-row ${status === 'claimed' ? 'reward-claimed' : ''} ${selected ? 'reward-selected' : ''}`}>
      <div className="flex flex-col items-start gap-2">
        <button
          aria-label={`LV.${reward.id} 요구량 합계 선택`}
          aria-pressed={selected}
          className={`grid size-5 place-items-center rounded-sm border transition-colors ${selected ? 'border-[#c9a96a]/60 bg-[#c9a96a]/18 text-[#e5cb94]' : 'border-white/15 bg-black/10 text-transparent hover:border-[#c9a96a]/35'}`}
          type="button"
          onClick={() => onToggleSelection(reward.id)}
        >
          <Check className="size-3" />
        </button>
        <span className="font-mono text-xs text-[#73786e]">LV.{String(reward.id).padStart(2, '0')}</span>
      </div>
      <div className="min-w-0">
        <h3 className="truncate text-sm font-medium text-[#e5e3dc]">{reward.name}</h3>
        <p className="mt-1 text-xs text-[#797e74]">{reward.category}</p>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {requirements.length > 0 ? requirements.map((requirement) => {
            const document = DOCUMENTS.find((item) => item.id === requirement.documentId)!;
            return (
              <span key={requirement.documentId} className="flex items-center gap-1.5 rounded-sm border border-white/9 bg-black/15 px-2.5 py-1.5 text-xs text-[#c1c5ba]">
                <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: document.color }} />
                {documentName(document, documentLanguage)} <strong className="font-mono text-[#e2e3dc]">×{requirement.count}</strong>
              </span>
            );
          }) : <span className="rounded-sm border border-dashed border-white/8 px-2.5 py-2 text-xs text-[#747a70]">요구 문서 미설정</span>}
        </div>

        <Button
          aria-expanded={quickEditorOpen}
          className="h-7 w-full rounded-sm border-white/8 text-xs text-[#999f94]"
          disabled={status === 'claimed'}
          variant="outline"
          onClick={onToggleEditor}
        >
          {quickEditorOpen ? '빠른 설정 닫기' : '빠른 설정'}
        </Button>

      </div>

      <div className="text-left sm:text-right">
        <p className={`font-mono text-xs ${total === reward.cost ? 'text-[#a9ada3]' : 'text-[#d2a36e]'}`}>TOTAL · {total}/{reward.cost}</p>
        {status === 'unconfigured' && requirements.length > 0 && (
          <p className="mt-1 text-[10px] text-[#b8875e]">
            {total < reward.cost ? `${reward.cost - total}개 더 설정` : `${total - reward.cost}개 초과`}
          </p>
        )}
        {status === 'short' && (
          <p className="mt-1 text-[10px] text-[#c98c6c]">
            {Object.entries(deficits).map(([id, count]) => {
              const document = DOCUMENTS.find((item) => item.id === id);
              return document ? `${documentName(document, documentLanguage)} ${count}` : '';
            }).join(' · ')} 부족
          </p>
        )}
      </div>

      <div className="reward-actions space-y-1.5">
        {manuallyClaimed ? (
          <Button
            className="manual-cancel h-8 w-full gap-1 whitespace-nowrap rounded-sm border-[#c9a96a]/30 bg-[#c9a96a]/10 px-1.5 text-[#e0c58d]"
            variant="outline"
            onClick={() => onToggleManualClaim(reward)}
          >
            <RotateCcw className="size-3" />수동 완료 취소
          </Button>
        ) : (
          <>
            <Button
              className={`h-8 w-full rounded-sm text-xs ${status === 'ready' ? 'border-[#9faa79]/35 bg-[#9faa79]/10 text-[#cbd5a7] hover:bg-[#9faa79]/18' : status === 'claimed' ? 'border-[#c9a96a]/30 bg-[#c9a96a]/10 text-[#e0c58d]' : 'border-white/8 bg-white/[0.025] text-[#686d64]'}`}
              disabled={!['ready', 'claimed'].includes(status)}
              variant="outline"
              onClick={() => onToggleClaim(reward)}
            >
              {status === 'claimed' && <Check />}{statusCopy[status]}
            </Button>
            {status !== 'claimed' && (
              <Button
                className="h-8 w-full rounded-sm border-white/10 text-xs text-[#9b9f96] hover:text-[#d4d6ce]"
                variant="outline"
                onClick={() => onToggleManualClaim(reward)}
              >
                <Check />수동 완료
              </Button>
            )}
          </>
        )}
      </div>

      {quickEditorOpen && (
        <section className="rounded-sm border border-[#c9a96a]/20 bg-[#10120f] p-3 shadow-[0_14px_35px_rgb(0_0_0/22%)] sm:col-start-2 sm:col-end-6 sm:p-4">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3 border-b border-white/7 pb-3">
            <div>
              <p className="text-sm font-medium text-[#e3e2db]">요구 문서 빠른 설정</p>
              <p className="mt-1 text-[11px] text-[#777d72]">게임 화면에 표시된 필요량을 입력하세요. 0인 문서는 자동으로 제외됩니다.</p>
            </div>
            <div className="ml-auto flex items-center gap-3">
              <Button
                aria-label={`레벨 ${reward.id} 요구 문서 초기화`}
                className="rounded-sm border-white/10 text-xs text-[#a6ab9f]"
                disabled={status === 'claimed' || total === 0}
                size="sm"
                variant="outline"
                onClick={() => onRequirementsChange(reward.id, [])}
              >
                <RotateCcw />초기화
              </Button>
              <div className="text-right">
                <p className="text-[10px] text-[#777d72]">입력 합계</p>
                <strong className={`font-mono text-lg ${total === reward.cost ? 'text-[#b8c394]' : 'text-[#d2a36e]'}`}>{total}<span className="text-xs text-[#777d72]"> / {reward.cost}</span></strong>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-2">
            {DOCUMENTS.map((document) => {
              const count = documentCount(document.id);
              const label = `레벨 ${reward.id} ${documentName(document, documentLanguage)}`;
              return (
                <div
                  key={document.id}
                  className={`rounded-sm border p-2.5 transition-colors ${count > 0 ? 'bg-white/[0.035]' : 'border-white/7 bg-black/10'}`}
                  style={count > 0 ? { borderColor: `${document.color}55` } : undefined}
                >
                  <div className="flex min-h-8 items-start gap-2">
                    <span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ backgroundColor: document.color }} />
                    <span className={`text-xs leading-4 ${count > 0 ? 'font-medium text-[#e0e2da]' : 'text-[#a5aa9f]'}`}>{documentName(document, documentLanguage)}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1">
                    <Button
                      aria-label={`${label} 요구량 1개 감소`}
                      className="inventory-step"
                      disabled={status === 'claimed' || count === 0}
                      size="icon"
                      variant="ghost"
                      onClick={() => setDocumentCount(document.id, count - 1)}
                    >
                      <Minus />
                    </Button>
                    <Input
                      aria-label={`${label} 빠른 설정 수량`}
                      className="h-9 w-11 rounded-sm border-white/10 px-1 text-center font-mono text-base"
                      disabled={status === 'claimed'}
                      min={0}
                      max={reward.cost}
                      type="number"
                      value={count}
                      onChange={(event) => setDocumentCount(document.id, Number(event.target.value))}
                    />
                    <Button
                      aria-label={`${label} 요구량 1개 증가`}
                      className="inventory-step"
                      disabled={status === 'claimed' || count >= reward.cost}
                      size="icon"
                      variant="ghost"
                      onClick={() => setDocumentCount(document.id, count + 1)}
                    >
                      <Plus />
                    </Button>
                    <Button
                      aria-label={`${label}에 남은 수량 채우기`}
                      className="h-9 flex-1 rounded-sm border-white/8 px-2 text-xs text-[#a6ab9f]"
                      disabled={status === 'claimed'}
                      variant="outline"
                      onClick={() => fillRemaining(document.id)}
                    >
                      나머지
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/6">
            <div
              className={`h-full transition-[width] ${total === reward.cost ? 'bg-[#9faa79]' : total > reward.cost ? 'bg-[#c97962]' : 'bg-[#c9a96a]'}`}
              style={{ width: `${Math.min(100, (total / reward.cost) * 100)}%` }}
            />
          </div>
        </section>
      )}
    </article>
  );
}
