/** Hardware-back handlers: the latest registered runs first; the first that returns true stops the walk. */
export class BackStack {
  readonly #handlers: (() => boolean)[] = [];

  push(handler: () => boolean): () => void {
    this.#handlers.push(handler);
    return () => {
      const i = this.#handlers.lastIndexOf(handler);
      if (i >= 0) this.#handlers.splice(i, 1);
    };
  }

  /** Returns true if some handler consumed the event. */
  dispatch(): boolean {
    for (let i = this.#handlers.length - 1; i >= 0; i--) {
      if (this.#handlers[i]?.()) return true;
    }
    return false;
  }
}
