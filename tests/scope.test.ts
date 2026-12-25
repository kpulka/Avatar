import { afterEach, describe, expect, it, vi } from 'vitest';
import { Scope } from '../src/app/scope';

describe('Scope', () => {
  afterEach(() => vi.restoreAllMocks());

  it('ends in the opposite order, and everything only once', () => {
    const scope = new Scope();
    const ended: string[] = [];
    scope.add(() => ended.push('first'));
    scope.use({ dispose: () => ended.push('second') });
    scope.use({ destroy: () => ended.push('third') });
    scope.end();
    scope.end();
    expect(ended).toEqual(['third', 'second', 'first']);
  });

  it('hands back what it gets, and calls its end on the object', () => {
    class Thing {
      public isOver = false;
      public dispose(): void {
        this.isOver = true;
      }
    }
    const scope = new Scope();
    const given = new Thing();
    const thing = scope.use(given);
    expect(thing).toBe(given);
    scope.end();
    expect(thing.isOver).toBe(true);
  });

  it('goes on after an error and reports it once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const scope = new Scope();
    const last = vi.fn();
    const error = new Error('broken');
    scope.add(last);
    scope.add(() => {
      throw error;
    });
    expect(() => scope.end()).not.toThrow();
    scope.end();
    expect(last).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls).toEqual([[expect.any(String), error]]);
  });

  it('an end that ends the scope again runs nothing twice', () => {
    const scope = new Scope();
    const first = vi.fn();
    const again = vi.fn(() => scope.end());
    scope.add(first);
    scope.add(again);
    scope.end();
    expect([first.mock.calls.length, again.mock.calls.length]).toEqual([1, 1]);
  });

  it('listens until the end', () => {
    const scope = new Scope();
    const target = new EventTarget() as Window;
    const handler = vi.fn();
    scope.listen(target, 'resize', handler);
    target.dispatchEvent(new Event('resize'));
    scope.end();
    target.dispatchEvent(new Event('resize'));
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
