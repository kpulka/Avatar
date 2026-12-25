// The build for a sub-path (GitHub Pages). Needs --pages.
import { open, pagesDist } from '../harness.mjs';
import { serveDist } from '../serve.mjs';

export default {
  'sub-path-build': [
    'pages',
    'a build for a sub-path (GitHub Pages) loads the real avatar and every file',
    async () => {
      if (!pagesDist) return [null, 'skipped: no --pages build given'];
      const p = await serveDist(pagesDist, '/Avatar/');
      const a = await open('Avatar/', { base: p.url });
      const errs = a.logs.filter((l) => /^\[(error|pageerror)\]/.test(l));
      const misses = p.misses.filter((m) => !/favicon/.test(m));
      await p.close();
      return [
        misses.length === 0 && errs.length === 0,
        `missing files: ${misses.join(', ') || 'none'}; errors: ${errs.join(' || ') || 'none'}`,
      ];
    },
  ],
};
