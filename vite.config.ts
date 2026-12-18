import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// Public assets keep their filenames. Version QR URLs so replacing a code invalidates cached copies.
function communityQr(filename: string) {
  const file = new URL(`./public/qr/${filename}`, import.meta.url);
  if (!existsSync(file)) return null;
  const version = createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 12);
  return `./qr/${filename}?v=${version}`;
}

function buildIdentity() {
  const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  const git = (...args: string[]) => execFileSync('git', args, {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000,
  }).trim();
  try {
    return { version, commit: git('rev-parse', 'HEAD'), dirty: !!git('status', '--porcelain') };
  } catch {
    return { version, commit: null, dirty: null };
  }
}

const meta = buildIdentity();
const source = meta.commit ? meta.commit.slice(0, 7) : '来源未知';

export default defineConfig({
  plugins: [{
    name: 'starfall-build-identity',
    transformIndexHtml(html) {
      return html.replace('%STARFALL_BUILD%', 'v' + meta.version + ' · ' + source + (meta.dirty ? ' · 本地修改' : ''));
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'build-meta.json', source: JSON.stringify(meta) + '\n' });
    },
  }],
  base: './',
  define: {
    __COMMUNITY_QRS__: JSON.stringify({
      group: communityQr('group-qr.png'),
      wechat: communityQr('wechat-pay.png'),
      alipay: communityQr('alipay-pay.png'),
    }),
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
});
