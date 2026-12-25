/** One timer that is set, set again or cleared. */
export class Alarm {
  private id: ReturnType<typeof setTimeout> | null = null;

  public get isSet(): boolean {
    return this.id !== null;
  }

  public set(ms: number, ring: () => void): void {
    this.clear();
    this.id = setTimeout(() => {
      this.id = null;
      ring();
    }, ms);
  }

  public clear(): void {
    if (this.id !== null) clearTimeout(this.id);
    this.id = null;
  }
}
