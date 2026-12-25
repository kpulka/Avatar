// The Studio, tab by tab.
import { AXE, open } from '../harness.mjs';

/** Runs in the page: what is wrong in the visible part of the Studio, or in the open dialog. */
async function studioFindings(inDialog) {
  const seen = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('.hidden');
  const out = (await globalThis.axe.run(document, { resultTypes: ['violations'] })).violations.map((v) => `axe ${v.id}`);
  const buttons = [...document.querySelectorAll('.studio-shell button, dialog[open] button')].filter(seen);
  const plain = document.body.appendChild(document.createElement('button'));
  const grey = getComputedStyle(plain).backgroundColor;
  plain.remove();
  for (const b of buttons) if (getComputedStyle(b).backgroundColor === grey) out.push(`default colour: ${b.textContent.trim()}`);
  if (inDialog) return out;
  const shell = document.querySelector('.studio-shell');
  if (!shell || !seen(shell)) return ['the Studio is not visible'];
  const walk = document.createTreeWalker(shell, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const text = walk.currentNode.nodeValue;
    if (/\p{Extended_Pictographic}/u.test(text) && !/^ALIGN/.test(text) && seen(walk.currentNode.parentElement))
      out.push(`emoji: ${text.trim()}`);
  }
  for (const p of shell.querySelectorAll('.panel')) {
    const s = [...p.querySelectorAll(':scope > .drawer-section')].filter(seen);
    s.slice(1).forEach((x, i) => {
      const gap = x.getBoundingClientRect().top - s[i].getBoundingClientRect().bottom;
      if (gap < 8) out.push(`gap ${Math.round(gap)} px above "${x.textContent.trim().slice(0, 24)}"`);
    });
  }
  if ([...document.querySelectorAll('.left-drawer')].filter(seen).length > 1) out.push('two left drawers are open');
  for (const t of document.querySelectorAll('.studio-left-toggle')) {
    const r = t.getBoundingClientRect();
    if (seen(t) && !t.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)))
      out.push(`covered: ${t.textContent.trim()}`);
  }
  return out;
}

export default {
  'studio-clean': [
    'studio',
    'every Studio tab, both left drawers and the settings: no accessibility finding, no unstyled button, no emoji, no covered or crowded part',
    async () => {
      const bad = new Map();
      const note = (what, where) => bad.set(what, [...(bad.get(what) ?? []), where]);
      for (const [width, height, theme] of [
        [1440, 900, 'dark'],
        [1152, 648, 'light'],
      ]) {
        const a = await open('?studio=1', { width, height, calm: true, theme });
        await a.page.evaluate(AXE);
        const look = async (where, inDialog = false) => {
          for (const f of await a.page.evaluate(studioFindings, inDialog)) note(f, `${width} ${where}`);
        };
        for (const tab of await a.page.$$('[role=tab]')) {
          await tab.click();
          await a.page.waitForTimeout(150);
          await look((await tab.textContent()).trim());
        }
        for (const i of [0, 1]) {
          await a.page.evaluate((n) => document.querySelectorAll('.studio-left-toggle')[n]?.click(), i);
          await a.page.waitForTimeout(150);
          await look(`left drawer ${i + 1}`);
        }
        await a.page.locator('.user-settings-btn').click();
        await a.page.waitForSelector('dialog[open]');
        await look('settings', true);
        await a.close();
      }
      return [
        bad.size === 0,
        bad.size
          ? `${bad.size} findings: ${[...bad]
              .slice(0, 12)
              .map(([w, at]) => `${w} (${[...new Set(at)][0]})`)
              .join(' | ')}`
          : 'nothing found in 2 sizes and both themes',
      ];
    },
  ],
};
