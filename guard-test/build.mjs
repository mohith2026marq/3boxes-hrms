/* Build the guard-test harness with Bun.build + an onResolve plugin that
 * maps 'next/navigation' to the local stub (bun would otherwise resolve the
 * REAL next package from /home/z/my-project/node_modules, whose useRouter
 * throws "expected app router to be mounted" outside a Next app). */
import path from 'path';

const result = await Bun.build({
  entrypoints: ['guard-test/harness.tsx'],
  outdir: 'guard-test/out',
  target: 'browser',
  format: 'esm',
  plugins: [{
    name: 'stub-next-navigation',
    setup(builder) {
      builder.onResolve({ filter: /^next\/navigation$/ }, () => ({
        path: path.resolve('guard-test/stub-router.js'),
      }));
    },
  }],
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
console.log('built:', result.outputs[0].path);
