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

export default defineConfig({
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
