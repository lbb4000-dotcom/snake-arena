/**
 * Памятка «? Как играть» (этап 7В): открывается из Меню и Паузы, прокручивается
 * на смартфоне и не ломает паузу/мультитач/Back. Только DOM и колбэки.
 */

export interface HowToPlayBlock {
  readonly id: string;
  readonly title: string;
  readonly symbol: string;
  readonly lines: readonly string[];
}

export const HOW_TO_PLAY_TITLE = '? КАК ИГРАТЬ';

export const HOW_TO_PLAY_BLOCKS: readonly HowToPlayBlock[] = [
  {
    id: 'controls',
    title: 'Управление и буст',
    symbol: '▲',
    lines: [
      '«Плавающий джойстик» появляется под пальцем, «Тык и полёт» ведёт змейку к точке касания.',
      'Крупная кнопка BOOST справа внизу; также работает второй палец или двойной тап. На ПК — WASD/стрелки и Пробел.',
      'Буст тратит энергию: на нуле каждые 0.6 с с хвоста сбрасывается кристалл. Турбо-зелье бустит бесплатно.',
    ],
  },
  {
    id: 'loot',
    title: 'Еда, зелья и щит',
    symbol: '◆',
    lines: [
      'Кристаллы растят массу и уровень эволюции, монеты идут в кошелёк и Гараж.',
      '6 зелий: Магнит, ×5 Масса, Турбо, Супер-манёвр, Орлиный глаз и Радар лута.',
      'Энергетический щит спасает от одной смерти, Крио-волна замедляет ботов; на арене бывают сюрпризы-сундуки и живые события.',
    ],
  },
  {
    id: 'evolution',
    title: 'Эволюция: большой ест маленького',
    symbol: '↗',
    lines: [
      'Уровень змеи 1–10 растёт по массе: толщина, голова и радиус подбора увеличиваются.',
      'Разница уровней 2 и больше: больший съедает меньшего в лоб без урона. Зелёный бейдж — добыча, красный — опасный хищник.',
      'Легендарный Квантовый Клинок Всевластия снижает порог пожирания врагов в лоб с +2 до +1 уровня.',
    ],
  },
  {
    id: 'bosses',
    title: 'Боссы Кампании',
    symbol: '☠',
    lines: [
      '6 боссов с бронёй и фазами: Железный Таран, Токсичная Гидра, Королева Роя, Мираж-Фантом, Ледяной Император и Неоновый Титан.',
      'Броню снимают удар головой, энерго-мины и мини-мины «Сверхновой»; оглушённый босс не наносит контактного урона.',
      'В Кампании 3 жизни (Эгида Титана даёт +1); смерть в бою с боссом отнимает один уровень эволюции.',
    ],
  },
  {
    id: 'perks',
    title: 'Квантовые перки',
    symbol: '✦',
    lines: [
      'При первом достижении Ур. 3, 5 и 7 за забег выбирается 1 из 3 перков; после потери уровня выбор не повторяется.',
      '6 перков: Огненный след, Шоковая аура, Квантовый пылесос, Бронебойный хвост, Энерго-вампир и Орбитальный щит.',
    ],
  },
  {
    id: 'contracts',
    title: 'Контракты, звёзды и Кубки',
    symbol: '★',
    lines: [
      'Контракты в HUD дают монеты, Кубки и XP; после выполнения приходит следующий.',
      '7 званий: Юный Пилот 0, Следопыт 100, Охотник 250, Капитан 450, Мастер Арены 700, Командир Отряда 1000, Легенда Арены 1500 Кубков.',
      'Кубки: +5 за Топ-5, +10 за Короля Арены (после 30 с), −10 за раннюю смерть вне Топ-5.',
      'Кампания: ★ за прохождение, ★★ за ≥2 жизней, ★★★ за 3 жизни или быструю победу (≤90 с); звёздные сундуки на 6★, 12★ и 16★.',
      'Уровень Пилота 1–50: каждый уровень +25 монет и +1% к монетам, каждый 5-й — Обычный сундук.',
    ],
  },
  {
    id: 'garage',
    title: 'Гараж, экипировка и сундуки',
    symbol: '⬢',
    lines: [
      '4 слота × 12 предметов × 4 редкости (Обычный, Редкий, Эпик, Легенда) — 48 вариантов; все надетые предметы видны на змейке.',
      'Прокачка предмета Ур. 1–5 за монеты; слияние 3→1 превращает 3 копии одной редкости в 1 копию следующей.',
      'Квантовые сундуки: Обычный 120 монет, Золотой 320; каждый 5-й Золотой гарантирует Эпик или Легенду (счётчик гарантии виден).',
      '4 Легендарные Реликвии: Клинок и Сердце — Золотой сундук, Эгида Титана — 16★, Реактор «Сверхновая» — 1500 Кубков.',
      '8 боевых спутников открываются за боссов, звёзды и сундуки; один активный помогает в бою.',
    ],
  },
  {
    id: 'updates',
    title: 'Обновления (OTA)',
    symbol: '⟳',
    lines: [
      'При запуске идёт тихая проверка обновлений; кнопка «Проверить обновления» есть в меню и настройках.',
      'Плашка «Доступна версия» предлагает «Обновить» или «Позже»; в настройках доступны откат и сброс к версии из APK.',
      'Оффлайн или браузер без приложения не мешают игре — проверка проходит тихо.',
    ],
  },
];

export interface HowToPlayCallbacks {
  onUiClick?(): void;
  onOpen?(): void;
  onClose?(): void;
}

export class HowToPlayOverlay {
  private readonly callbacks: HowToPlayCallbacks;
  private readonly overlay: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly closeButton: HTMLButtonElement;
  private openValue = false;

  constructor(host: HTMLElement, callbacks: HowToPlayCallbacks = {}) {
    this.callbacks = callbacks;
    const overlay = document.createElement('div');
    overlay.className = 'howto-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Как играть');

    const panel = document.createElement('div');
    panel.className = 'howto-panel';

    const header = document.createElement('header');
    header.className = 'howto-header';
    const title = document.createElement('h2');
    title.className = 'howto-title';
    title.textContent = HOW_TO_PLAY_TITLE;
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'howto-close';
    closeButton.setAttribute('aria-label', 'Закрыть памятку «Как играть»');
    closeButton.textContent = '×';
    closeButton.addEventListener('click', () => {
      click();
      this.close();
    });
    header.append(title, closeButton);

    const body = document.createElement('div');
    body.className = 'howto-body';
    for (let i = 0; i < HOW_TO_PLAY_BLOCKS.length; i++) {
      const block = HOW_TO_PLAY_BLOCKS[i] as HowToPlayBlock;
      const section = document.createElement('section');
      section.className = 'howto-block';
      section.dataset.topic = block.id;
      const icon = document.createElement('span');
      icon.className = 'howto-block-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = block.symbol;
      const content = document.createElement('div');
      content.className = 'howto-block-content';
      const heading = document.createElement('h3');
      heading.className = 'howto-block-title';
      heading.textContent = block.title;
      content.append(heading);
      for (let line = 0; line < block.lines.length; line++) {
        const paragraph = document.createElement('p');
        paragraph.className = 'howto-block-line';
        paragraph.textContent = block.lines[line] ?? '';
        content.append(paragraph);
      }
      section.append(icon, content);
      body.append(section);
    }

    panel.append(header, body);
    overlay.append(panel);
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) {
        click();
        this.close();
      }
    });
    host.append(overlay);

    this.overlay = overlay;
    this.panel = panel;
    this.closeButton = closeButton;

    function click(): void {
      if (callbacks.onUiClick !== undefined) callbacks.onUiClick();
    }
  }

  get isOpen(): boolean {
    return this.openValue;
  }

  open(): void {
    if (this.openValue) return;
    this.openValue = true;
    this.overlay.hidden = false;
    this.panel.classList.add('is-open');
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
}
