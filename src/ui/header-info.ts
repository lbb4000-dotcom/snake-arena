/**
 * Подробные окна кликабельной шапки меню (этап 7В): Звание/Кубки,
 * Уровень Пилота 1–50, Звёзды X/18 ★ и Монеты. Данные берутся из
 * существующих progression-функций 7Б; оверлей только отображает состояние.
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
  isCampaignLevelUnlocked,
  nextTrophyRank,
  pilotCoinMultiplier,
  pilotXpProgress,
  rankIndexForTrophies,
  totalStars,
} from '../game/progression';
import type { RewardBundle } from '../game/progression';
import { CHEST_PRICES } from '../game/equipment';
import { equipmentItemById, parseEquipmentKey } from '../game/equipment';
import { canClaimStarChest, canClaimTrophyReward } from '../save/progression';
import { createDefaultSave } from '../save/defaults';
import type { SaveData } from '../save/schema';

export type HeaderInfoSection = 'rank' | 'pilot' | 'stars' | 'coins';

export const HEADER_INFO_SECTIONS: readonly HeaderInfoSection[] = ['rank', 'pilot', 'stars', 'coins'];

export const HEADER_INFO_TITLES: Readonly<Record<HeaderInfoSection, string>> = {
  rank: 'Звание и Кубки',
  pilot: 'Уровень Пилота',
  stars: 'Звёзды и награды',
  coins: 'Монеты и баланс',
};

export interface HeaderInfoCallbacks {
  onUiClick?(): void;
  onOpen?(): void;
  onClose?(): void;
}

const STAGE_TITLES: readonly string[] = [
  'Железный Таран',
  'Токсичная Гидра',
  'Королева Роя',
  'Мираж-Фантом',
  'Ледяной Император',
  'Неоновый Титан',
];

export function formatRewardBundle(reward: RewardBundle): string {
  const parts: string[] = [];
  if (reward.coins > 0) parts.push(`+${reward.coins} монет`);
  if (reward.xp > 0) parts.push(`+${reward.xp} XP`);
  if (reward.commonChests > 0) parts.push(`Обычный сундук ×${reward.commonChests}`);
  if (reward.goldenChests > 0) parts.push(`Золотой сундук ×${reward.goldenChests}`);
  if (reward.items !== undefined) {
    for (let i = 0; i < reward.items.length; i++) {
      const grant = reward.items[i];
      if (grant === undefined) continue;
      const info = parseEquipmentKey(grant.key);
      const item = info === null ? null : equipmentItemById(info.itemId);
      parts.push(`${item === null ? grant.key : item.title} ×${grant.count}`);
    }
  }
  return parts.join(' · ') || '—';
}

function isSection(value: string): value is HeaderInfoSection {
  return value === 'rank' || value === 'pilot' || value === 'stars' || value === 'coins';
}

export class HeaderInfoOverlay {
  private readonly callbacks: HeaderInfoCallbacks;
  private readonly overlay: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly body: HTMLDivElement;
  private readonly closeButton: HTMLButtonElement;
  private data: SaveData = createDefaultSave();
  private sectionValue: HeaderInfoSection = 'rank';
  private openValue = false;

  constructor(host: HTMLElement, callbacks: HeaderInfoCallbacks = {}) {
    this.callbacks = callbacks;
    const overlay = document.createElement('div');
    overlay.className = 'header-info-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Подробности прогресса');

    const panel = document.createElement('div');
    panel.className = 'header-info-panel';

    const header = document.createElement('header');
    header.className = 'header-info-header';
    const title = document.createElement('h2');
    title.className = 'header-info-title';
    title.textContent = HEADER_INFO_TITLES.rank;
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'header-info-close';
    closeButton.setAttribute('aria-label', 'Закрыть подробности');
    closeButton.textContent = '×';
    closeButton.addEventListener('click', () => {
      if (this.callbacks.onUiClick !== undefined) this.callbacks.onUiClick();
      this.close();
    });
    header.append(title, closeButton);

    const body = document.createElement('div');
    body.className = 'header-info-body';
    panel.append(header, body);
    overlay.append(panel);
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) {
        if (this.callbacks.onUiClick !== undefined) this.callbacks.onUiClick();
        this.close();
      }
    });
    host.append(overlay);

    this.overlay = overlay;
    this.panel = panel;
    this.titleEl = title;
    this.body = body;
    this.closeButton = closeButton;
  }

  get isOpen(): boolean {
    return this.openValue;
  }

  get section(): HeaderInfoSection {
    return this.sectionValue;
  }

  setData(data: SaveData): void {
    this.data = data;
    if (this.openValue) this.render();
  }

  open(section: HeaderInfoSection): void {
    if (!isSection(section)) return;
    this.sectionValue = section;
    this.openValue = true;
    this.overlay.hidden = false;
    this.panel.classList.add('is-open');
    this.render();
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

  destroy(): void {
    this.overlay.remove();
  }

  private render(): void {
    this.titleEl.textContent = HEADER_INFO_TITLES[this.sectionValue];
    const nodes: HTMLElement[] = [];
    switch (this.sectionValue) {
      case 'rank':
        this.renderRank(nodes);
        break;
      case 'pilot':
        this.renderPilot(nodes);
        break;
      case 'stars':
        this.renderStars(nodes);
        break;
      case 'coins':
        this.renderCoins(nodes);
        break;
    }
    this.body.replaceChildren(...nodes);
  }

  private renderRank(nodes: HTMLElement[]): void {
    const data = this.data;
    const index = rankIndexForTrophies(data.trophies);
    const rank = TROPHY_RANKS[index] ?? TROPHY_RANKS[0];
    const next = nextTrophyRank(data.trophies);
    const summary = document.createElement('div');
    summary.className = 'header-info-summary';
    const current = document.createElement('strong');
    current.className = 'header-info-rank-current';
    current.textContent = rank === undefined ? 'Юный Пилот' : rank.title;
    const trophies = document.createElement('span');
    trophies.className = 'header-info-trophies';
    trophies.textContent = `Кубки: ${data.trophies}`;
    const nextLine = document.createElement('span');
    nextLine.className = 'header-info-next';
    nextLine.textContent =
      next === null
        ? 'Максимальное звание достигнуто'
        : `До «${next.title}»: ${Math.max(0, next.minTrophies - data.trophies)} Кубков (порог ${next.minTrophies})`;
    summary.append(current, trophies, nextLine);
    const bar = document.createElement('div');
    bar.className = 'header-info-bar';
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
    ranksTitle.textContent = 'Иерархия званий (7)';
    nodes.push(ranksTitle);
    const ranksList = document.createElement('div');
    ranksList.className = 'header-ranks';
    for (let i = 0; i < TROPHY_RANKS.length; i++) {
      const entry = TROPHY_RANKS[i];
      if (entry === undefined) continue;
      const row = document.createElement('div');
      row.className = 'header-rank-row';
      row.dataset.rank = entry.id;
      if (i === index) row.classList.add('is-current');
      if (i < index) row.classList.add('is-reached');
      const name = document.createElement('span');
      name.textContent = `${i + 1}. ${entry.title}`;
      const value = document.createElement('span');
      value.textContent = `${entry.minTrophies} Кубков${i === index ? ' · текущее' : ''}`;
      row.append(name, value);
      ranksList.append(row);
    }
    nodes.push(ranksList);

    const roadTitle = document.createElement('h3');
    roadTitle.textContent = 'Дорога Кубков: награды за пороги';
    nodes.push(roadTitle);
    const road = document.createElement('div');
    road.className = 'header-road';
    for (let i = 0; i < TROPHY_ROAD_MILESTONES.length; i++) {
      const milestone = TROPHY_ROAD_MILESTONES[i];
      if (milestone === undefined) continue;
      const claimed = data.claimedTrophyRewards.includes(milestone.threshold);
      const canClaim = canClaimTrophyReward(data, milestone.threshold);
      const row = document.createElement('div');
      row.className = 'header-road-row';
      row.dataset.threshold = String(milestone.threshold);
      if (claimed) row.classList.add('is-claimed');
      const head = document.createElement('strong');
      head.textContent = `${milestone.threshold} Кубков · ${milestone.rankTitle}`;
      const reward = document.createElement('span');
      reward.textContent = formatRewardBundle(milestone.reward);
      const state = document.createElement('span');
      state.className = 'header-road-state';
      state.textContent = claimed ? 'Получено' : canClaim ? 'Можно забрать в окне прогресса' : 'Ещё не достигнуто';
      row.append(head, reward, state);
      road.append(row);
    }
    nodes.push(road);
  }

  private renderPilot(nodes: HTMLElement[]): void {
    const data = this.data;
    const progress = pilotXpProgress(data.xp);
    const need = progress.need;
    const summary = document.createElement('div');
    summary.className = 'header-info-summary';
    const level = document.createElement('strong');
    level.className = 'header-info-pilot-level';
    level.textContent = `Пилот Ур. ${progress.level}/${PILOT_MAX_LEVEL}`;
    const xp = document.createElement('span');
    xp.className = 'header-info-pilot-xp';
    xp.textContent =
      progress.level >= PILOT_MAX_LEVEL
        ? `XP: ${data.xp} · максимум`
        : `XP: ${data.xp} (${Math.floor(progress.into)}/${need} до следующего)`;
    const bonus = document.createElement('span');
    bonus.className = 'header-info-pilot-bonus';
    const percent = Math.round((pilotCoinMultiplier(progress.level) - 1) * 100);
    bonus.textContent = `Бонус к монетам: +${percent}%`;
    summary.append(level, xp, bonus);
    const bar = document.createElement('div');
    bar.className = 'header-info-bar';
    const fill = document.createElement('i');
    const ratio = need > 0 ? Math.max(0, Math.min(1, progress.into / need)) : 1;
    fill.style.width = `${(ratio * 100).toFixed(1)}%`;
    bar.append(fill);
    summary.append(bar);
    nodes.push(summary);

    const rules = document.createElement('ul');
    rules.className = 'header-info-list';
    const lines: readonly string[] = [
      `Каждый уровень Пилота: +${PILOT_LEVEL_UP_COINS} монет и +${Math.round(PILOT_COIN_BONUS_PER_LEVEL * 100)}% к монетам накопительно (сейчас +${percent}%).`,
      `Каждый ${PILOT_CHEST_EVERY}-й уровень (5, 10, … 50) даёт Обычный сундук.`,
      'XP за забег: 2 за кристалл, 8 за убийство, 40 за босса, 1 за каждые 100 px дистанции + XP контрактов.',
    ];
    for (let i = 0; i < lines.length; i++) {
      const li = document.createElement('li');
      li.textContent = lines[i] ?? '';
      rules.append(li);
    }
    nodes.push(rules);

    const chests = document.createElement('div');
    chests.className = 'header-info-chests';
    const common = document.createElement('span');
    common.className = 'header-info-chest-common';
    common.textContent = `Обычные сундуки: ${data.chests.common}`;
    const golden = document.createElement('span');
    golden.className = 'header-info-chest-golden';
    golden.textContent = `Золотые сундуки: ${data.chests.golden}`;
    chests.append(common, golden);
    nodes.push(chests);
  }

  private renderStars(nodes: HTMLElement[]): void {
    const data = this.data;
    const stars = totalStars(data.stageStars);
    const summary = document.createElement('div');
    summary.className = 'header-info-summary';
    const total = document.createElement('strong');
    total.className = 'header-info-stars';
    total.textContent = `Звёзды: ${stars}/${TOTAL_MAX_STARS}`;
    const hint = document.createElement('span');
    hint.textContent = '★ пройден · ★★ ≥2 жизней · ★★★ 3 жизни или быстрая победа (≤90 с)';
    summary.append(total, hint);
    nodes.push(summary);

    const levels = document.createElement('div');
    levels.className = 'header-star-levels';
    for (let level = 1; level <= STAGE_COUNT; level++) {
      const unlocked = isCampaignLevelUnlocked(data.campaign.level, level);
      const earned = data.stageStars[level - 1] ?? 0;
      const row = document.createElement('div');
      row.className = 'header-star-level';
      row.dataset.level = String(level);
      if (!unlocked) row.classList.add('is-locked');
      const name = document.createElement('span');
      name.textContent = `Ур. ${level} · ${STAGE_TITLES[level - 1] ?? ''}`;
      const starsEl = document.createElement('span');
      let text = '';
      for (let i = 0; i < STAGE_MAX_STARS; i++) text += i < earned ? '★' : '☆';
      starsEl.textContent = `${text}${unlocked ? '' : ' · закрыто'}`;
      row.append(name, starsEl);
      levels.append(row);
    }
    nodes.push(levels);

    const chestTitle = document.createElement('h3');
    chestTitle.textContent = 'Звёздные сундуки';
    nodes.push(chestTitle);
    const chests = document.createElement('div');
    chests.className = 'header-star-chests';
    for (let i = 0; i < STAR_CHEST_REWARDS.length; i++) {
      const def = STAR_CHEST_REWARDS[i];
      if (def === undefined) continue;
      const claimed = data.claimedStarChests.includes(def.threshold);
      const canClaim = canClaimStarChest(data, def.threshold);
      const row = document.createElement('div');
      row.className = 'header-star-chest';
      row.dataset.threshold = String(def.threshold);
      if (claimed) row.classList.add('is-claimed');
      const head = document.createElement('strong');
      head.textContent = `${def.threshold}★ · ${def.title}`;
      const reward = document.createElement('span');
      reward.textContent = formatRewardBundle(def.reward);
      const state = document.createElement('span');
      state.className = 'header-star-state';
      state.textContent = claimed ? 'Получено' : canClaim ? 'Можно забрать' : 'Недоступно';
      row.append(head, reward, state);
      chests.append(row);
    }
    nodes.push(chests);
  }

  private renderCoins(nodes: HTMLElement[]): void {
    const data = this.data;
    const summary = document.createElement('div');
    summary.className = 'header-info-summary';
    const balance = document.createElement('strong');
    balance.className = 'header-info-coins-balance';
    balance.textContent = `Баланс: ${data.coins} монет`;
    const hint = document.createElement('span');
    hint.textContent = 'Монеты тратятся в Гараже: апгрейды, скины, прокачка предметов и Квантовые сундуки.';
    summary.append(balance, hint);
    nodes.push(summary);

    const pricesTitle = document.createElement('h3');
    pricesTitle.textContent = 'Квантовые сундуки';
    nodes.push(pricesTitle);
    const prices = document.createElement('div');
    prices.className = 'header-info-chest-prices';
    const common = document.createElement('span');
    common.className = 'header-info-chest-price';
    common.textContent = `Обычный сундук — ${CHEST_PRICES.common} монет (в наличии: ${data.chests.common})`;
    const golden = document.createElement('span');
    golden.className = 'header-info-chest-price';
    golden.textContent = `Золотой сундук — ${CHEST_PRICES.golden} монет (в наличии: ${data.chests.golden})`;
    const pity = document.createElement('span');
    pity.className = 'header-info-pity';
    pity.textContent = `Гарантия Золотого сундука: ${data.chestPity}/4 · осталось ${5 - data.chestPity} золотых до Эпик/Легенды`;
    prices.append(common, golden, pity);
    nodes.push(prices);

    const earnTitle = document.createElement('h3');
    earnTitle.textContent = 'Как заработать монеты';
    nodes.push(earnTitle);
    const list = document.createElement('ul');
    list.className = 'header-info-list';
    const lines: readonly string[] = [
      'Собирай золотые монеты с лута и дропа поверженных врагов (+1 монета за сигнал).',
      'Выполняй контракты: награды в монетах, Кубках и XP.',
      'Забирай награды Дороги Кубков и звёздных сундуков в окне «Звания, Пилот и Звёзды».',
      'Уровни Пилота дают +25 монет, а Пилот повышает все монетные награды на +1% за уровень.',
      'Ядро Алчности и Бронебойный хвост увеличивают добычу монет в бою.',
    ];
    for (let i = 0; i < lines.length; i++) {
      const li = document.createElement('li');
      li.textContent = lines[i] ?? '';
      list.append(li);
    }
    nodes.push(list);
  }
}
