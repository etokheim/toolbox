const REVEAL_CLASSES = ['tbw-tree-slide-in', 'tbw-tree-fade-in', 'tbw-group-slide-in', 'tbw-group-fade-in'];
/** Keyframes owned by reveal / settle classes (see toggle-motion.css); legacy class names kept for overrides. */
const OWNED_ANIMATIONS = new Set([
  ...REVEAL_CLASSES,
  'tbw-reveal-move',
  'tbw-reveal-fade',
  'tbw-reveal-highlight',
  'tbw-row-settle',
]);

type Vars = Readonly<Record<string, string>>;

/** Decorative snapshots are not newly revealed logical rows. */
export function stripRevealAnimation(element: HTMLElement): void {
  element.classList.remove(...REVEAL_CLASSES, 'tbw-row-settle');
}

/** Owns transient reveal state by logical occurrence, never by pooled DOM slot. */
export class RevealAnimation {
  #active = new Map<HTMLElement, { key: unknown; className: string; vars?: Vars; finish: (event: Event) => void }>();

  /**
   * Releases reveals whose row left `body`, changed occurrence, or lost its
   * class. Core row rendering resets `className`, and Chrome never fires
   * `animationcancel`, so these entries are pruned without reading styles.
   * `enabled` is lazy and optional: it reads computed style, so scroll frames
   * omit it and only renders that may start reveals consult it.
   */
  reconcile(body: Element | null | undefined, keyOf: (element: HTMLElement) => unknown, enabled?: () => boolean): void {
    for (const [element, state] of this.#active) {
      if (
        element.parentElement !== body ||
        !element.classList.contains(state.className) ||
        keyOf(element) !== state.key
      )
        this.#release(element);
    }
    if (this.#active.size === 0 || !enabled || enabled()) return;
    this.clear();
  }

  /** `vars` are written inline for the reveal's lifetime and removed on release. */
  apply(element: HTMLElement, key: unknown, className: string, vars?: Vars): void {
    if (this.#active.get(element)?.key === key) return;
    this.#release(element);
    const finish = (event: Event) => {
      if (event.target !== element || !OWNED_ANIMATIONS.has((event as AnimationEvent).animationName)) return;
      // A class runs several keyframes (move, fade, tint); release after the last one.
      const running = element
        .getAnimations?.()
        .some((a) => OWNED_ANIMATIONS.has((a as CSSAnimation).animationName) && a.playState !== 'finished');
      if (!running) this.#release(element);
    };
    this.#active.set(element, { key, className, vars, finish });
    for (const name in vars) element.style.setProperty(name, vars[name]);
    element.classList.add(className);
    element.addEventListener('animationend', finish);
    element.addEventListener('animationcancel', finish);
  }

  clear(): void {
    for (const element of this.#active.keys()) this.#release(element);
  }

  /** Drop `element`'s reveal (another owner takes it over). */
  release(element: HTMLElement): void {
    this.#release(element);
  }

  #release(element: HTMLElement): void {
    const state = this.#active.get(element);
    if (!state) return;
    element.classList.remove(state.className);
    for (const name in state.vars) element.style.removeProperty(name);
    element.removeEventListener('animationend', state.finish);
    element.removeEventListener('animationcancel', state.finish);
    this.#active.delete(element);
  }
}
