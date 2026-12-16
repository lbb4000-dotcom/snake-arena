/**
 * Окно прогресса этапа 7Б: вкладки «Звания и Кубки» (7 званий + Дорога
 * Кубков с кнопками «Забрать награду»), «Уровень Пилота» (1–50, бонусы и
 * сундуки) и «Звёзды и награды» (6 уровней Кампании, звёздные сундуки
 * 6★/12★/16★, запуск открытых уровней). Оверлей только рисует состояние и
 * шлёт колбэки; изменения сохранения выполняет приложение.
 */
import {
  PILOT_CHEST_EVERY,
  PILOT_COIN_BONUS_PER_LEVEL,
  PILOT_LEVEL_UP_COINS,
  PILOT_MAX_LEVEL,
  STAR_CHEST_REWARDS,
  STAGE_COUNT,
  STAGE_MAX_STARS,
  TOTAL_MAX_STARS,
  TROPHY_RANKS,
  TROPHY_ROAD_MILESTONES,
  nextTrophyRank,
  pilotCoinMultiplier,
  pilotXpProgress,
  rankIndexForTrophies,
  totalStars,
  isCampaignLevelUnlocked,
} from '../game/progression';
import type { RewardBundle } from '../game/progression';
import { canClaimStarChest, canClaimTrophyReward } from '../save/progression';
import { createDefaultSave } from '../save/defaults';
import type { SaveData } from '../save/schema';

export type ProgressionTab = 'rank' | 'pilot' | 'stars';

export interface ProgressionCallbacks {
  onClaimStarChest(threshold: number): void;
  onClaimTrophyReward(threshold: number): void;
  onPlayCampaignLevel(level: number): void;
  onUiClick?(): void;
  onOpen?(): void;
  onClose?(): void;
}

function formatReward(reward: RewardBundle): string {
  const parts: string[] = [];
  if (reward.coins > 0) parts.push(`+${reward.coins} монет`);
  if (reward.xp > 0) parts.push(`+${reward.xp} XP`);
  if (reward.commonChests > 0) parts.push(`Обычный сундук ×${reward.commonChests}`);
  if (reward.goldenChests > 0) parts.push(`Золотой сундук ×${reward.goldenChests}`);
  return parts.join(' · ') || '—';
}

function stageTitle(level: number): string {
  const titles: readonly string[] = [
    'Железный Таран',
    'Токсичная Гидра',
    'Королева Роя',
    'Мираж-Фантом',
    'Ледяной Император',
    'Неоновый Титан',
  ];
  return titles[level - 1] ?? `Уровень ${level}`;
}

export class ProgressionOverlay {
  private readonly callbacks: ProgressionCallbacks;
  private readonly overlay: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly tabButtons: HTMLButtonElement[] = [];
  private readonly sections: HTMLElement[] = [];
  private readonly rankBody: HTMLDivElement;
  private readonly pilotBody: HTMLDivElement;
  private readonly starsBody: HTMLDivElement;
  private readonly closeButton: HTMLButtonElement;
  private data: SaveData = createDefaultSave();
  private openValue = false;
  private tabValue: ProgressionTab = 'rank';

  constructor(host: HTMLElement, callbacks: ProgressionCallbacks) {
    this.callbacks = callbacks;
    const overlay = document.createElement('div');
    overlay.className = 'progression-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Прогресс');

    const panel = document.createElement('div');
    panel.className = 'progression-panel';

    const header = document.createElement('header');
    header.className = 'progression-header';
    const title = document.createElement('h2');
    title.className = 'progression-title';
    title.textContent = 'ПРОГРЕСС';
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'progression-close';
    closeButton.setAttribute('aria-label', 'Закрыть окно прогресса');
    closeButton.textContent = '×';
    closeButton.addEventListener('click', () => this.close());
    header.append(title, closeButton);

    const tabs = document.createElement('nav');
    tabs.className = 'progression-tabs';
    const tabDefs: readonly { id: ProgressionTab; label: string }[] = [
      { id: 'rank', label: 'Звания и Кубки' },
      { id: 'pilot', label: 'Уровень Пилота' },
      { id: 'stars', label: 'Звёзды и награды' },
    ];
    for (let i = 0; i < tabDefs.length; i++) {
      const def = tabDefs[i] as { id: ProgressionTab; label: string };
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'progression-tab';
      button.dataset.progressTab = def.id;
      button.textContent = def.label;
      button.addEventListener('click', () => {
        if (this.callbacks.onUiClick !== undefined) this.callbacks.onUiClick();
        this.showTab(def.id);
      });
      this.tabButtons.push(button);
      tabs.append(button);
    }

    const body = document.createElement('div');
    body.className = 'progression-body';
    const rankBody = document.createElement('div');
    rankBody.className = 'progression-section';
    rankBody.dataset.progressPanel = 'rank';
    const pilotBody = document.createElement('div');
    pilotBody.className = 'progression-section';
    pilotBody.dataset.progressPanel = 'pilot';
    const starsBody = document.createElement('div');
    starsBody.className = 'progression-section';
    starsBody.dataset.progressPanel = 'stars';
    body.append(rankBody, pilotBody, starsBody);
    this.sections.push(rankBody, pilotBody, starsBody);

    panel.append(header, tabs, body);
    overlay.append(panel);
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) this.close();
      else event.stopPropagation();
    });
    host.append(overlay);

    this.overlay = overlay;
    this.panel = panel;
    this.rankBody = rankBody;
    this.pilotBody = pilotBody;
    this.starsBody = starsBody;
    this.closeButton = closeButton;
    this.syncTabs();
  }

  get isOpen(): boolean {
    return this.openValue;
  }

  get activeTab(): ProgressionTab {
    return this.tabValue;
  }

  setData(data: SaveData): void {
    this.data = data;
    if (this.openValue) this.render();
  }

  open(tab?: ProgressionTab): void {
    if (tab !== undefined) this.tabValue = tab;
    this.openValue = true;
    this.overlay.hidden = false;
    this.panel.classList.add('is-open');
    this.render();
    this.syncTabs();
    this.closeButton.focus();
    if (this.callbacks.onOpen !== undefined) this.callbacks.onOpen();
  }

  close(): void {
    if (!this.openValue) return;
    this.openValue = false;
    this.overlay.hidden = true;
    this.panel.classList.remove('is-open');
    if (this.callbacks.onClose !== undefined) this.callbacks.onClose();
  }

  showTab(tab: ProgressionTab): void {
    this.tabValue = tab;
    this.syncTabs();
  }

  destroy(): void {
    this.overlay.remove();
  }

  private syncTabs(): void {
    for (let i = 0; i < this.tabButtons.length; i++) {
      const button = this.tabButtons[i] as HTMLButtonElement;
      const selected = button.dataset.progressTab === this.tabValue;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-selected', selected ? 'true' : 'false');
    }
    for (let i = 0; i < this.sections.length; i++) {
      const section = this.sections[i] as HTMLElement;
      section.hidden = section.dataset.progressPanel !== this.tabValue;
    }
  }

  private render(): void {
    this.renderRank();
    this.renderPilot();
    this.renderStars();
  }

  private renderRank(): void {
    const data = this.data;
    const rankIndex = rankIndexForTrophies(data.trophies);
    const rank = TROPHY_RANKS[rankIndex] ?? TROPHY_RANKS[0];
    const next = nextTrophyRank(data.trophies);
    const nodes: HTMLElement[] = [];

    const summary = document.createElement('div');
    summary.className = 'progression-summary';
    const currentTitle = document.createElement('strong');
    currentTitle.className = 'progression-rank-title';
    currentTitle.textContent = rank === undefined ? 'Юный Пилот' : rank.title;
    const trophies = document.createElement('span');
    trophies.className = 'progression-trophies';
    trophies.textContent = `Кубки: ${data.trophies}`;
    const nextLabel = document.createElement('span');
    nextLabel.className = 'progression-next';
    nextLabel.textContent =
      next === null ? 'Максимальное звание' : `До «${next.title}»: ${next.minTrophies - data.trophies} кубков`;
    summary.append(currentTitle, trophies, nextLabel);
    const bar = document.createElement('div');
    bar.className = 'progression-bar';
    const fill = document.createElement('i');
    const base = rank === undefined ? 0 : rank.minTrophies;
    const target = next === null ? base : next.minTrophies;
    const ratio =
      next === null || target <= base
        ? 1
        : Math.max(0, Math.min(1, (data.trophies - base) / (target - base)));
    fill.style.width = `${(ratio * 100).toFixed(1)}%`;
    bar.append(fill);
    summary.append(bar);
    nodes.push(summary);

    const ranksTitle = document.createElement('h3');
    ranksTitle.textContent = '7 званий';
    nodes.push(ranksTitle);
    const ranksList = document.createElement('div');
    ranksList.className = 'progression-ranks';
    for (let i = 0; i < TROPHY_RANKS.length; i++) {
      const item = TROPHY_RANKS[i] as (typeof TROPHY_RANKS)[number];
      const row = document.createElement('div');
      row.className = 'progression-rank-row';
      row.dataset.rank = item.id;
      if (i === rankIndex) row.classList.add('is-current');
      if (i < rankIndex) row.classList.add('is-reached');
      const name = document.createElement('span');
      name.textContent = item.title;
      const value = document.createElement('span');
      value.textContent = `${item.minTrophies} кубков`;
      row.append(name, value);
      ranksList.append(row);
    }
    nodes.push(ranksList);

    const roadTitle = document.createElement('h3');
    roadTitle.textContent = 'Дорога Кубков';
    nodes.push(roadTitle);
    const road = document.createElement('div');
    road.className = 'progression-road';
    for (let i = 0; i < TROPHY_ROAD_MILESTONES.length; i++) {
      const milestone = TROPHY_ROAD_MILESTONES[i] as (typeof TROPHY_ROAD_MILESTONES)[number];
      const claimed = data.claimedTrophyRewards.includes(milestone.threshold);
      const canClaim = canClaimTrophyReward(data, milestone.threshold);
      const row = document.createElement('div');
      row.className = 'trophy-reward';
      row.dataset.threshold = String(milestone.threshold);
      const info = document.createElement('div');
      info.className = 'trophy-reward-info';
      const head = document.createElement('strong');
      head.textContent = `${milestone.threshold} кубков · ${milestone.rankTitle}`;
      const reward = document.createElement('span');
      reward.textContent = formatReward(milestone.reward);
      info.append(head, reward);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'progression-claim';
      button.dataset.action = 'claim-trophy';
      button.dataset.threshold = String(milestone.threshold);
      button.textContent = claimed ? 'Получено' : 'Забрать награду';
      button.disabled = claimed || !canClaim;
      if (claimed) button.classList.add('is-claimed');
      button.addEventListener('click', () => {
        if (this.callbacks.onUiClick !== undefined) this.callbacks.onUiClick();
        this.callbacks.onClaimTrophyReward(milestone.threshold);
      });
      row.append(info, button);
      road.append(row);
    }
    nodes.push(road);

    this.rankBody.replaceChildren(...nodes);
  }

  private renderPilot(): void {
    const data = this.data;
    const progress = pilotXpProgress(data.xp);
    const need = progress.need;
    const nodes: HTMLElement[] = [];

    const summary = document.createElement('div');
    summary.className = 'progression-summary';
    const level = document.createElement('strong');
    level.className = 'progression-pilot-level';
    level.textContent = `Пилот Ур. ${progress.level}/${PILOT_MAX_LEVEL}`;
    const xp = document.createElement('span');
    xp.textContent =
      progress.level >= PILOT_MAX_LEVEL
        ? `XP: ${data.xp} · максимум`
        : `XP: ${data.xp} (${Math.floor(progress.into)}/${need})`;
    const bonus = document.createElement('span');
    bonus.className = 'progression-pilot-bonus';
    const percent = Math.round((pilotCoinMultiplier(progress.level) - 1) * 100);
    bonus.textContent = `Бонус к монетам: +${percent}% (+${Math.round(PILOT_COIN_BONUS_PER_LEVEL * 100)}% за уровень)`;
    summary.append(level, xp, bonus);
    const bar = document.createElement('div');
    bar.className = 'progression-bar';
    const fill = document.createElement('i');
    const ratio = need > 0 ? Math.max(0, Math.min(1, progress.into / need)) : 1;
    fill.style.width = `${(ratio * 100).toFixed(1)}%`;
    bar.append(fill);
    summary.append(bar);
    nodes.push(summary);

    const info = document.createElement('ul');
    info.className = 'progression-pilot-info';
    const lines: readonly string[] = [
      `Каждый уровень Пилота: +${PILOT_LEVEL_UP_COINS} монет и +${Math.round(PILOT_COIN_BONUS_PER_LEVEL * 100)}% к монетам накопительно.`,
      `Каждый ${PILOT_CHEST_EVERY}-й уровень (5, 10, … 50) — Обычный сундук.`,
      'XP за забег: 2 за кристалл, 8 за убийство, 40 за босса, 1 за 100 px дистанции + XP контрактов.',
    ];
    for (let i = 0; i < lines.length; i++) {
      const li = document.createElement('li');
      li.textContent = lines[i] ?? '';
      info.append(li);
    }
    nodes.push(info);

    const chests = document.createElement('div');
    chests.className = 'progression-chests';
    const common = document.createElement('span');
    common.className = 'progression-chest-common';
    common.textContent = `Обычные сундуки: ${data.chests.common}`;
    const golden = document.createElement('span');
    golden.className = 'progression-chest-golden';
    golden.textContent = `Золотые сундуки: ${data.chests.golden}`;
    chests.append(common, golden);
    nodes.push(chests);

    this.pilotBody.replaceChildren(...nodes);
  }

  private renderStars(): void {
    const data = this.data;
    const stars = totalStars(data.stageStars);
    const nodes: HTMLElement[] = [];

    const summary = document.createElement('div');
    summary.className = 'progression-summary';
    const total = document.createElement('strong');
    total.className = 'progression-stars-total';
    total.textContent = `Звёзды Кампании: ${stars}/${TOTAL_MAX_STARS}`;
    const hint = document.createElement('span');
    hint.textContent = '★ пройден · ★★ ≥2 жизней · ★★★ 3 жизни или быстрая победа (≤90 с)';
    summary.append(total, hint);
    nodes.push(summary);

    const levels = document.createElement('div');
    levels.className = 'progression-stages';
    for (let level = 1; level <= STAGE_COUNT; level++) {
      const unlocked = isCampaignLevelUnlocked(data.campaign.level, level);
      const earned = data.stageStars[level - 1] ?? 0;
      const row = document.createElement('div');
      row.className = 'star-level';
      row.dataset.level = String(level);
      if (!unlocked) row.classList.add('is-locked');
      const name = document.createElement('strong');
      name.textContent = `Ур. ${level} · ${stageTitle(level)}`;
      const starsEl = document.createElement('span');
      starsEl.className = 'star-level-stars';
      let starText = '';
      for (let i = 0; i < STAGE_MAX_STARS; i++) starText += i < earned ? '★' : '☆';
      starsEl.textContent = starText;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'progression-play';
      button.dataset.action = 'play-campaign-level';
      button.dataset.level = String(level);
      button.textContent = unlocked ? 'Играть' : 'Закрыто';
      button.disabled = !unlocked;
      button.addEventListener('click', () => {
        if (this.callbacks.onUiClick !== undefined) this.callbacks.onUiClick();
        this.callbacks.onPlayCampaignLevel(level);
      });
      row.append(name, starsEl, button);
      levels.append(row);
    }
    nodes.push(levels);

    const chestTitle = document.createElement('h3');
    chestTitle.textContent = 'Звёздные сундуки';
    nodes.push(chestTitle);
    const chests = document.createElement('div');
    chests.className = 'progression-star-chests';
    for (let i = 0; i < STAR_CHEST_REWARDS.length; i++) {
      const def = STAR_CHEST_REWARDS[i] as (typeof STAR_CHEST_REWARDS)[number];
      const claimed = data.claimedStarChests.includes(def.threshold);
      const canClaim = canClaimStarChest(data, def.threshold);
      const row = document.createElement('div');
      row.className = 'star-chest';
      row.dataset.threshold = String(def.threshold);
      const info = document.createElement('div');
      info.className = 'star-chest-info';
      const head = document.createElement('strong');
      head.textContent = def.title;
      const reward = document.createElement('span');
      reward.textContent = formatReward(def.reward);
      info.append(head, reward);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'progression-claim';
      button.dataset.action = 'claim-star';
      button.dataset.threshold = String(def.threshold);
      button.textContent = claimed ? 'Получено' : 'Забрать награду';
      button.disabled = claimed || !canClaim;
      if (claimed) button.classList.add('is-claimed');
      button.addEventListener('click', () => {
        if (this.callbacks.onUiClick !== undefined) this.callbacks.onUiClick();
        this.callbacks.onClaimStarChest(def.threshold);
      });
      row.append(info, button);
      chests.append(row);
    }
    nodes.push(chests);

    this.starsBody.replaceChildren(...nodes);
  }
}
