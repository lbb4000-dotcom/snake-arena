/** DOM-кнопка BOOST этапа 5Б: крупная, справа внизу, с safe-area. */
export class BoostButton {
  readonly element: HTMLButtonElement;
  private activeValue = false;

  constructor(host: HTMLElement) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'boost-button';
    button.setAttribute('aria-label', 'Буст — удерживайте кнопку или второй палец');
    button.setAttribute('aria-pressed', 'false');
    const label = document.createElement('span');
    label.className = 'boost-button-label';
    label.textContent = 'BOOST';
    const hint = document.createElement('span');
    hint.className = 'boost-button-hint';
    hint.textContent = 'удерживай';
    button.append(label, hint);
    host.append(button);
    this.element = button;
  }

  setActive(active: boolean): void {
    const next = Boolean(active);
    if (next === this.activeValue) return;
    this.activeValue = next;
    this.element.classList.toggle('is-active', next);
    this.element.setAttribute('aria-pressed', next ? 'true' : 'false');
  }

  setVisible(visible: boolean): void {
    this.element.hidden = !visible;
  }

  destroy(): void {
    this.element.remove();
  }
}
