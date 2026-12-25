/**
 * Doc-sync gate for ARCHITECTURE.md (14-05, ARCH-04 / ARCH-08): the parts of the document that
 * restate data the code already owns must agree with it, so the doc cannot silently drift.
 *
 *  - the layer table equals LAYER_MAY_IMPORT (tests/layering-rules.ts, the data the layering gate enforces),
 *  - the event catalog lists exactly the AppEvents keys, and its producer / consumer files are
 *    exactly the files that call emit(...) / on(...) for that event,
 *  - every reference has the form `path`, `path#name` or `path#Class.member`, and the file really
 *    contains the name. Line numbers are not allowed: nobody notices when they are wrong (19-03).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LAYER_MAY_IMPORT, LAYER_ORDER } from './layering-rules';
import { defined } from './helpers/defined';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DOC = readFileSync(join(ROOT, 'ARCHITECTURE.md'), 'utf8');

function between(text: string, start: string, end: string): string {
  const from = text.indexOf(start);
  const to = text.indexOf(end);
  expect(from, `marker ${start}`).toBeGreaterThanOrEqual(0);
  expect(to, `marker ${end}`).toBeGreaterThan(from);
  return text.slice(from + start.length, to);
}

function tableRows(block: string): string[][] {
  return block
    .split(/\r?\n/)
    .filter((line) => line.startsWith('|') && !/^\|[-| ]+\|$/.test(line))
    .slice(1) // header row
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim())
    );
}

const backticked = (cell: string): string[] => [...cell.matchAll(/`([^`]+)`/g)].map((m) => defined(m[1]));

function walkTs(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const child = join(dir, name);
    return statSync(child).isDirectory() ? walkTs(child) : child.endsWith('.ts') ? [child] : [];
  });
}

const SRC_FILES = walkTs(join(ROOT, 'src')).map((f) => f.slice(ROOT.length).replace(/\\/g, '/'));

/** A reference in the document: `path`, `path#name` or `path#Class.member`. */
const REFERENCE =
  /`((?:src|tests|docs|public|a2f|scripts|\.github)\/[\w./-]+\.[a-z0-9]+|(?:vite|eslint)\.config\.ts|tsconfig[\w.]*\.json|package\.json)(?:#([\w.]+))?`/g;

/** Whether the source contains `name`, or declares `Class.member`. A comment does not count: it can outlive the code. */
function hasName(source: string, name: string): boolean {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(?<!:)\/\/.*/g, '');
  const [owner = '', member] = name.split('.');
  if (member === undefined) return new RegExp(`\\b${owner}\\b`).test(code);
  // Prettier ends a class, an interface and a type with a line that begins with "}", and indents their members by two
  // spaces. So a call such as `source.start()` inside a method does not count as a member `start`.
  const body = new RegExp(`^(?:export )?(?:abstract )?(?:class|interface|type) ${owner}\\b[\\s\\S]*?^\\}`, 'm').exec(code)?.[0] ?? '';
  return new RegExp(`^  (?:[a-z]+ )*${member}\\b`, 'm').test(body);
}

/** `captions.ts` or `types/avatar.ts` -> the single src file it names. */
function resolveSrc(name: string): string {
  const matches = SRC_FILES.filter((f) => f === `src/${name}` || f.endsWith(`/${name}`));
  expect(matches, `ARCHITECTURE.md names "${name}"; it must match exactly one file under src/`).toHaveLength(1);
  return defined(matches[0]);
}

describe('ARCHITECTURE.md is in sync with the code (14-05)', () => {
  it('layer table matches the layering contract (LAYER_MAY_IMPORT)', () => {
    const rows = tableRows(between(DOC, '<!-- layer-table:start -->', '<!-- layer-table:end -->'));
    const documented = new Map(rows.map((cells) => [backticked(defined(cells[0]))[0] ?? '', cells]));
    expect([...documented.keys()].sort()).toEqual([...LAYER_ORDER].sort());
    for (const layer of LAYER_ORDER) {
      const mayImportCell = defined(documented.get(layer)?.[2], `row for ${layer}`);
      const listed = mayImportCell === 'nothing' ? [] : backticked(mayImportCell);
      expect([...listed].sort(), `May import of ${layer}`).toEqual([...LAYER_MAY_IMPORT[layer]].sort());
    }
  });

  it('event catalog lists exactly the AppEvents keys, with their real producer and consumer files', () => {
    const appTypes = readFileSync(join(ROOT, 'src/app/app-types.ts'), 'utf8');
    const block = defined(/export interface AppEvents[^{]*\{([\s\S]*?)\n\}/.exec(appTypes)?.[1], 'AppEvents block');
    const keys = [...block.matchAll(/^\s*'([a-z0-9:]+)':/gm)].map((m) => defined(m[1]));
    expect(keys.length).toBeGreaterThan(10);

    const rows = tableRows(between(DOC, '<!-- event-catalog:start -->', '<!-- event-catalog:end -->'));
    const events = rows.map((cells) => backticked(defined(cells[0]))[0] ?? '');
    expect([...events].sort()).toEqual([...keys].sort());

    const files = SRC_FILES.filter((f) => f !== 'src/app/events.ts' && f !== 'src/prod/embed-bridge.ts');
    const text = new Map(files.map((f) => [f, readFileSync(join(ROOT, f), 'utf8')]));
    const filesCalling = (verb: 'emit' | 'on', event: string): string[] =>
      files.filter((f) => new RegExp(`\\.${verb}\\(\\s*'${event}'`).test(defined(text.get(f)))).sort();
    const cited = (cell: string): string[] =>
      [
        ...new Set(
          backticked(cell)
            .map((token) => token.replace(/[:#].*$/, ''))
            .filter((n) => n.endsWith('.ts'))
            .map(resolveSrc)
        ),
      ].sort();

    for (const cells of rows) {
      const event = defined(backticked(defined(cells[0]))[0]);
      // payload cell: any cited file must exist
      for (const token of backticked(defined(cells[1]))) {
        if (/\.ts(?:[:#]|$)/.test(token)) resolveSrc(token.replace(/[:#].*$/, ''));
      }
      expect(cited(defined(cells[2])), `producers of ${event}`).toEqual(filesCalling('emit', event));
      expect(cited(defined(cells[3])), `consumers of ${event}`).toEqual(filesCalling('on', event));
    }
  });

  it('cites names, never line numbers', () => {
    const withLine = DOC.match(/`(?:[\w./-]+\.(?:ts|css|json|md|html|yml))?:-?\d+(?:-:?\d+)?`/g) ?? [];
    expect(withLine, `${withLine.length} references with a line number`).toEqual([]);
  });

  it('every cited file exists and contains the cited name', () => {
    const problems: string[] = [];
    let count = 0;
    for (const [, path, name] of DOC.matchAll(REFERENCE)) {
      count += 1;
      const file = defined(path);
      const abs = join(ROOT, file);
      if (!existsSync(abs)) problems.push(`${file}: file does not exist`);
      else if (name && !hasName(readFileSync(abs, 'utf8'), name)) problems.push(`${file}#${name}: the file has no such name`);
    }
    expect(count).toBeGreaterThan(30);
    expect(problems).toEqual([]);
  });

  it('the name check sees a missing name', () => {
    const source = [
      '/** The old name was playSound. */',
      'export class Engine {',
      '  public play(): void {',
      '    source.start(); // used to call resume()',
      '  }',
      '}',
      'export const stopAll = (): void => undefined;',
    ].join('\n');
    expect(hasName(source, 'stopAll')).toBe(true);
    expect(hasName(source, 'Engine.play')).toBe(true);
    expect(hasName(source, 'pauseAll'), 'not in the file').toBe(false);
    expect(hasName(source, 'playSound'), 'only in a comment').toBe(false);
    expect(hasName(source, 'Engine.stopAll'), 'only outside of the class').toBe(false);
    expect(hasName(source, 'Engine.start'), 'only called inside the class').toBe(false);
  });

  it('is linked from README and the planning index', () => {
    expect(readFileSync(join(ROOT, 'README.md'), 'utf8')).toContain('(ARCHITECTURE.md)');
    expect(readFileSync(join(ROOT, '.planning/README.md'), 'utf8')).toContain('(../ARCHITECTURE.md)');
    expect(posix.basename('ARCHITECTURE.md')).toBe('ARCHITECTURE.md');
  });
});
