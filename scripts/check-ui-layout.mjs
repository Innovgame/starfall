#!/usr/bin/env node
/**
 * Real-browser geometry & interaction layout gate for Starfall DLS v4.2.
 * Launches system Chrome headless via CDP over Vite preview (zero extra deps).
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { preview } from 'vite';

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
].filter(Boolean);

const chromePath = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!chromePath) {
  console.error('Chrome executable not found. Set CHROME_PATH to run layout verification.');
  process.exit(1);
}

async function launchChrome() {
  const proc = spawn(
    chromePath,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu-sandbox',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--remote-debugging-port=0',
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => reject(new Error(`Chrome startup timeout: ${stderr}`)), 15000);
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}): ${stderr}`));
    });
  });

  const baseHttp = wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '');
  const listRes = await fetch(`${baseHttp}/json/list`);
  const targets = await listRes.json();
  const pageTarget = targets.find((t) => t.type === 'page');
  assert(pageTarget?.webSocketDebuggerUrl, 'No page target found');

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const evalJs = async (expression) => {
    const res = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res.result?.value;
  };

  return {
    send,
    evalJs,
    close: async () => {
      ws.close();
      proc.kill('SIGTERM');
    },
  };
}

async function waitFor(fn, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error('Timed out waiting for condition');
}

async function runViewport(cdp, url, width, height, label) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 2,
    mobile: width < 768,
  });
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await cdp.send('Page.navigate', { url });
  await waitFor(() => cdp.evalJs(`Boolean(document.querySelector('#app.live'))`), 20000);
  await cdp.evalJs(`document.fonts.ready.then(() => true)`);

  const report = await cdp.evalJs(`(() => {
    const rect = (sel) => {
      const el = document.querySelector(sel);
      if (!el || el.hidden) return null;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return null;
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) };
    };
    const loadedFonts = [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family);
    const overflowEls = [...document.querySelectorAll('html, body, #app, .hud, #hud-top, #hud-top > *, #hud-bottom, .crystal-wing, #mobile-dock')]
      .filter(el => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
      .map(el => (el.id || el.className) + ':' + el.scrollWidth + '>' + el.clientWidth);
    return {
      fonts: {
        geist: loadedFonts.includes('Geist'),
        mono: loadedFonts.includes('Geist Mono'),
      },
      overflowEls,
      top: rect('#hud-top'),
      trigger: rect('#btn-scenes'),
      list: rect('#scene-switcher'),
      shortcuts: rect('#community-actions'),
      communityButtons: document.querySelectorAll('#community-actions button:not([hidden])').length,
      separator: rect('#community-actions > span'),
      labelFits: document.getElementById('scene-name').scrollWidth <= document.getElementById('scene-name').clientWidth,
      tools: rect('#top-tools'),
      themeWing: rect('#theme-wing'),
      stageWing: rect('#stage-wing'),
      mobileDock: rect('#mobile-dock'),
    };
  })()`);

  assert(report.fonts.geist, `[${label}] Geist local font not loaded`);
  assert(report.fonts.mono, `[${label}] Geist Mono local font not loaded`);
  assert.equal(report.overflowEls.length, 0, `[${label}] Horizontal overflow: ${report.overflowEls.join(', ')}`);

  const mobile = width < 768;
  assert(report.top, `[${label}] #hud-top missing`);
  assert(report.top.h <= (mobile ? 40 : 44), `[${label}] #hud-top too tall: ${report.top.h}px`);
  assert(!report.list && report.labelFits, `[${label}] Scene list visible or label clipped on entry`);
  assert.equal(Boolean(report.shortcuts), report.communityButtons > 0, `[${label}] Empty community group`);
  assert.equal(Boolean(report.separator), report.communityButtons === 2, `[${label}] Stray community separator`);
  assert(report.trigger.x === report.top.x && report.trigger.right <= (report.shortcuts ?? report.tools).x &&
    (!report.shortcuts || report.shortcuts.right <= report.tools.x), `[${label}] Top controls overlap or scene picker is not on the left`);

  const picker = await cdp.evalJs(`(() => {
    const trigger = document.getElementById('btn-scenes');
    const list = document.getElementById('scene-switcher');
    trigger.click();
    const current = list.querySelector('[aria-current="true"]');
    const rows = [...list.querySelectorAll('button')].map(btn => btn.getBoundingClientRect());
    const vertical = rows.length > 1 && rows.every((r, i) => r.height > 0 && (!i || r.top >= rows[i - 1].bottom));
    const open = !list.hidden && trigger.getAttribute('aria-expanded') === 'true' &&
      list.getBoundingClientRect().left === trigger.getBoundingClientRect().left && document.activeElement === current;
    current.click();
    return { open, vertical, closed: list.hidden && document.activeElement === trigger };
  })()`);
  assert(picker.open && picker.vertical && picker.closed, `[${label}] Scene picker failed: ${JSON.stringify(picker)}`);

  const formations = await cdp.evalJs(`(() => {
    const byId = id => document.getElementById(id);
    const mobile = ${mobile};
    const trigger = byId(mobile ? 'mob-btn-stage' : 'btn-formations');
    const panel = byId(mobile ? 'mobile-sheet' : 'formation-picker');
    const mode = () => byId('mode-label').textContent;
    trigger.click();
    const options = [...panel.querySelectorAll('[data-formation]')];
    const visible = options.every(b => {
      const r = b.getBoundingClientRect();
      return r.width > 0 && r.height >= 44 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
    });
    const year = panel.querySelector('[data-formation="year"]');
    year.click();
    const chosen = mode() === '2027' && byId('liauto-mode-label').textContent === '2027' &&
      byId('mode-pips').children[2].classList.contains('active') && panel.hidden && document.activeElement === trigger;
    trigger.click();
    const active = panel.querySelector('[aria-pressed="true"][data-formation]')?.dataset.formation;
    panel.querySelector('[data-formation="year"]').click();
    const key = key => window.dispatchEvent(new KeyboardEvent('keydown', { key }));
    key('x');
    const next = mode();
    key('3');
    const direct = mode();
    byId('btn-climax').click();
    const salvo = mode();
    if (mobile) {
      trigger.click();
      const target = panel.querySelector('[data-formation="year"]');
      target.focus();
      key('i');
      if (document.activeElement !== target || byId('mobile-climax').getAttribute('aria-pressed') !== 'false') {
        throw Error('Ending a salvo lost formation focus or left stale playback state');
      }
      byId('btn-sheet-close').click();
    }
    byId('btn-replay').click();
    return [options.length, visible, chosen, active, next, direct, salvo, mode()];
  })()`);
  assert.deepEqual(formations, [4, true, true, 'year', '英文', '2027', '祝福', '宫灯'], `[${label}] formation picker: ${JSON.stringify(formations)}`);

  if (!mobile) {
    assert(report.themeWing && report.stageWing, `[${label}] Bottom wings missing`);
    assert.equal(report.themeWing.h, 48, `[${label}] Left wing height != 48px (${report.themeWing.h})`);
    assert.equal(report.stageWing.h, 48, `[${label}] Right wing height != 48px (${report.stageWing.h})`);
    const corridor = report.stageWing.x - report.themeWing.right;
    if (width >= 1440) {
      assert(corridor >= 420, `[${label}] Bottom center corridor ${corridor}px < 420px`);
    } else {
      assert(corridor >= 160, `[${label}] Bottom center corridor too tight: ${corridor}px`);
    }

    // Test Studio Blade open & Escape restore + Audio & Tools mutual exclusion
    const bladeCheck = await cdp.evalJs(`(() => {
      const rendererHidden = !/WebGPU|WebGL/i.test(document.body.innerText);
      document.getElementById('btn-studio').click();
      const blade = document.getElementById('studio-blade');
      const r = blade.getBoundingClientRect();
      const topR = document.getElementById('hud-top').getBoundingClientRect();
      const botR = document.getElementById('hud-bottom').getBoundingClientRect();
      document.getElementById('btn-audio').click();
      const audioOpen = !document.getElementById('audio-panel').hidden && blade.hidden;
      document.getElementById('btn-more').click();
      const renderer = document.querySelector('#tools-panel #renderer-mode');
      const rendererInfo = renderer?.offsetWidth > 0 && renderer.textContent === 'WebGL2 HDR' && !renderer.closest('button');
      const toolsOpen = !document.getElementById('tools-panel').hidden && document.getElementById('audio-panel').hidden;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const allClosed = document.getElementById('tools-panel').hidden && document.activeElement?.id === 'btn-more';
      return {
        bladeClearTop: r.top >= topR.bottom,
        bladeClearBottom: r.bottom <= botR.top + 1,
        audioOpen,
        toolsOpen,
        rendererHidden, rendererInfo,
        allClosed,
      };
    })()`);
    assert(bladeCheck.bladeClearTop, `[${label}] Studio blade overlaps top bar`);
    assert(bladeCheck.bladeClearBottom, `[${label}] Studio blade overlaps bottom wings`);
    assert(bladeCheck.audioOpen, `[${label}] Audio popover did not mutually exclude blade`);
    assert(bladeCheck.rendererHidden && bladeCheck.rendererInfo, `[${label}] Renderer must appear only as read-only info in More`);
    assert(bladeCheck.toolsOpen, `[${label}] Tools popover did not mutually exclude audio`);
    assert(bladeCheck.allClosed, `[${label}] Escape did not close popover & restore focus`);

    // Test honest mode cycling across non-Christmas scene (newyear)
    const modeChanged = await cdp.evalJs(`(() => {
      const before = document.getElementById('mode-label').textContent;
      document.getElementById('btn-mode').click();
      const after = document.getElementById('mode-label').textContent;
      const pips = document.querySelectorAll('#mode-pips .mode-pip').length;
      return { before, after, pips };
    })()`);
    assert.notEqual(modeChanged.before, modeChanged.after, `[${label}] Mode label stayed frozen on newyear`);
    assert.equal(modeChanged.pips, 4, `[${label}] Expected 4 discrete mode pips on newyear`);

    console.log(`PASS [${label}] top=${report.top.h}px wings=${report.themeWing.h}px corridor=${corridor}px mode=${modeChanged.before}->${modeChanged.after}`);
  } else {
    assert(report.mobileDock && report.mobileDock.h === 52, `[${label}] #mobile-dock missing or height != 52px`);

    const mobCheck = await cdp.evalJs(`(() => {
      const topBefore = document.getElementById('hud-top').getBoundingClientRect();
      document.getElementById('mob-btn-theme').click();
      const topAfter = document.getElementById('hud-top').getBoundingClientRect();
      const sheetVisible = !document.getElementById('mobile-sheet').hidden;
      const dockInert = document.getElementById('mobile-dock').inert === true;
      document.getElementById('btn-sheet-close').click();
      const dockRestored = document.getElementById('mobile-dock').inert === false;
      return {
        dy: Math.abs(topAfter.top - topBefore.top),
        dw: Math.abs(topAfter.width - topBefore.width),
        sheetVisible,
        dockInert,
        dockRestored,
      };
    })()`);
    assert.equal(mobCheck.dy, 0, `[${label}] Mobile top bar shifted vertically on sheet open`);
    assert.equal(mobCheck.dw, 0, `[${label}] Mobile top bar changed width on sheet open`);
    assert(mobCheck.sheetVisible && mobCheck.dockInert && mobCheck.dockRestored, `[${label}] Mobile sheet/dock inert lifecycle failed`);
    console.log(`PASS [${label}] top=${report.top.h}px mobileDock=${report.mobileDock.h}px sheet-dy=0`);
  }
}

const server = await preview({ preview: { port: 0, host: '127.0.0.1' } });
const address = server.httpServer.address();
const baseUrl = `http://127.0.0.1:${address.port}/`;
const cdp = await launchChrome();

try {
  await cdp.send('Page.enable');
  // Exercise automatic fallback without making the product expose a renderer override.
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `Object.defineProperty(navigator, 'gpu', { value: undefined })`,
  });
  await runViewport(cdp, baseUrl, 1440, 900, '1440x900 desktop');
  // Follow recommendations until a palette is explicitly selected, even if it's already active.
  const themes = await cdp.evalJs(`(() => {
    const current = () => document.querySelector('#theme-beads [aria-checked="true"]').dataset.themeId;
    const scene = id => {
      document.getElementById('btn-scenes').click();
      const item = document.querySelector('[data-scene="' + id + '"]');
      item.click();
      if (!document.getElementById('scene-switcher').hidden || item.getAttribute('aria-current') !== 'true' ||
          item.textContent !== document.getElementById('scene-name').textContent) throw Error('Failed to select ' + id);
    };
    scene('snow');
    const recommended = current();
    document.querySelector('#theme-beads [aria-checked="true"]').click();
    scene('meteor');
    const pinned = current();
    document.querySelector('[data-theme-id="imperial-emerald"]').click();
    scene('newyear');
    return [recommended, pinned, current()];
  })()`);
  assert.deepEqual(themes, ['arctic-aurora', 'arctic-aurora', 'imperial-emerald']);
  console.log('PASS scene recommendations and explicit theme selection');

  await cdp.evalJs(`localStorage.setItem('celestial-noel-blessing', JSON.stringify({ greetingTitle: 'Happy New Year', fireworkText: '2027 新年快乐' }))`);
  await runViewport(cdp, baseUrl, 1280, 720, '1280x720 compact');
  const legacy = await cdp.evalJs(`(() => {
    localStorage.removeItem('celestial-noel-blessing');
    const text = () => document.getElementById('input-firework-text').value;
    const current = text();
    document.querySelector('[data-scene="snow"]').click();
    return [current, text()];
  })()`);
  assert.deepEqual(legacy, ['新年快乐', '瑞雪兆丰年'], 'Legacy greeting must follow the scene');
  await runViewport(cdp, baseUrl, 390, 844, '390x844 mobile');
  await runViewport(cdp, baseUrl, 320, 568, '320x568 small phone');

  // Verify Li Auto 32:9 dual-screen layout (aspect >= 2.75)
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 2560, height: 800, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: `${baseUrl}?case=liauto` });
  await waitFor(() => cdp.evalJs(`Boolean(document.querySelector('#app.live'))`), 20000);
  const liauto = await cdp.evalJs(`(() => {
    const isDual = document.body.classList.contains('is-liauto-dual');
    const wing = document.getElementById('liauto-wing').getBoundingClientRect();
    return { isDual, left: Math.round(wing.left), right: Math.round(wing.right), w: Math.round(wing.width), h: Math.round(wing.height) };
  })()`);
  assert(liauto.isDual && liauto.left > 1280 && liauto.right <= 2560 && liauto.w > 200, `Li Auto blade geometry invalid: ${JSON.stringify(liauto)}`);
  console.log(`PASS [2560x800 Li Auto 32:9] dual=true right-half blade x=${liauto.left}..${liauto.right}`);

  // Change the actual viewport and density without reloading the experience.
  await cdp.evalJs(`document.getElementById('btn-liauto-collapse').click()`);
  for (const [width, height, deviceScaleFactor, layout] of [
    [1680, 720, 1, 'ultrawide'], [900, 310, 1, 'ultrawide'],
    [390, 844, 1, 'standard'], [390, 844, 1.25, 'standard'],
    [844, 390, 1.25, 'ultrawide'], [1440, 900, 1, 'standard'], [2560, 800, 1, 'liauto-dual'],
  ]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false });
    await waitFor(() => cdp.evalJs(`(() => {
      const canvas = document.getElementById('scene');
      const wing = document.getElementById('liauto-wing');
      return document.body.dataset.layout === '${layout}' &&
        Boolean(wing.offsetWidth) === ${layout === 'liauto-dual'} &&
        canvas.width === ${Math.floor(width * deviceScaleFactor)} && canvas.height === ${Math.floor(height * deviceScaleFactor)};
    })()`));
  }
  console.log('PASS viewport changes, rotation, density and passenger panel recovery');

  // Verify shared link opens BlessingFinale invitation with audio-unlock CTA (fresh query forces full boot)
  const payload = Buffer.from(
    JSON.stringify({ t: 'rose-gold', g: 'Happy New Year', o: 'TO: Friend', l: ['Starlight wishes'], s: 'Tester', f: '2027' })
  ).toString('base64url');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
  await cdp.send('Page.navigate', { url: `${baseUrl}?shared=1#share=${payload}` });
  await waitFor(() => cdp.evalJs(`Boolean(document.querySelector('#app.live'))`), 20000);
  const sharedOk = await cdp.evalJs(`(() => {
    const ov = document.getElementById('blessing-finale-overlay');
    const audioBtn = document.getElementById('btn-finale-enter-audio');
    const to = document.getElementById('finale-to')?.textContent;
    const theme = document.querySelector('#theme-beads [aria-checked="true"]').dataset.themeId;
    return { visible: !ov.classList.contains('hidden'), audioCta: !audioBtn.hidden, to, theme };
  })()`);
  assert(sharedOk.visible && sharedOk.audioCta && sharedOk.to === 'TO: Friend', `Shared link check failed: ${JSON.stringify(sharedOk)}`);
  assert.equal(sharedOk.theme, 'rose-gold', 'Scene recommendation replaced shared theme');
  const sharedOptions = await cdp.evalJs(`(() => {
    document.getElementById('btn-formations').click();
    return [...document.querySelectorAll('#formation-picker [data-formation]')].map(b => b.textContent);
  })()`);
  assert.deepEqual(sharedOptions, ['星穹宫灯', '祝福 · 2027', '2027', 'HAPPY NEW YEAR']);
  console.log('PASS [shared #share= link] invitation, audio CTA and distinct formation labels');
} finally {
  await cdp.close();
  server.httpServer.close();
}
