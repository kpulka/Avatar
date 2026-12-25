/** Whoever creates something names its end in the same line, so the composition root cannot forget it. */
export class Scope {
  private readonly ends: Array<() => void> = [];

  public add(end: () => void): void {
    this.ends.push(end);
  }

  public listen<K extends keyof WindowEventMap>(target: Window, type: K, handler: (event: WindowEventMap[K]) => void): void {
    target.addEventListener(type, handler);
    this.add(() => target.removeEventListener(type, handler));
  }

  /** Returns the thing itself. */
  public use<T extends { dispose(): void } | { destroy(): void }>(thing: T): T {
    this.add(() => ('dispose' in thing ? thing.dispose() : thing.destroy()));
    return thing;
  }

  /** The last one goes first: what was built later may still use what was there before. A second call does nothing. */
  public end(): void {
    for (let end = this.ends.pop(); end; end = this.ends.pop()) {
      try {
        end();
      } catch (error) {
        console.warn('[Scope] A part could not be released, the others are:', error);
      }
    }
  }
}
