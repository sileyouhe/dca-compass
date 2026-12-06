import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

export const electronBuildOptions = {
  entryPoints: ['electron/main.ts', 'electron/preload.ts'],
  outdir: 'dist-electron',
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  sourcemap: false,
  external: ['electron'],
  outExtension: { '.js': '.cjs' },
  logLevel: 'info',
};

export async function buildElectron() {
  await build(electronBuildOptions);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  buildElectron().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
