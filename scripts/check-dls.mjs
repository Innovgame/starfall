#!/usr/bin/env node
/**
 * Deterministic DLS v4.2 compliance checker for Starfall.
 * Guards font preloads, strict z-index stack, keyboard focus, reduced-motion,
 * unified Lucide SVG icons, zero-emoji UI policy, and CSS modularity budgets.
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const errors = [];

function read(rel) {
  const full = resolve(root, rel);
  if (!existsSync(full)) {
    errors.push(`Missing required DLS file: ${rel}`);
    return '';
  }
  return readFileSync(full, 'utf8');
}

const fontsCss = read('src/styles/fonts.css');
for (const file of ['geist-sans-latin.woff2', 'geist-mono-latin.woff2']) {
  if (!existsSync(resolve(root, 'public/fonts', file))) {
    errors.push(`Missing required font: public/fonts/${file}`);
  }
  if (!fontsCss.includes(`/fonts/${file}`)) {
    errors.push(`fonts.css: missing local source /fonts/${file}`);
  }
}

const tokensCss = read('src/styles/tokens.css');
const hudCss = read('src/styles/hud.css');
const theaterCss = read('src/styles/theater.css');
const iconsTs = read('src/ui/icons.ts');

if (!tokensCss.includes(':root[data-theme="dark"]')) {
  errors.push('tokens.css: missing Obsidian Sapphire dark semantic block');
}

// Guard Z-Index discipline, keyboard focus and reduced motion in each module
for (const [name, css] of [
  ['hud.css', hudCss],
  ['theater.css', theaterCss],
]) {
  for (const match of css.matchAll(/z-index\s*:\s*([^;}]+)/gi)) {
    const val = match[1].trim();
    if (!/^var\(--z-[a-z0-9-]+\)$/.test(val) && !/^[012]$/.test(val)) {
      const line = css.slice(0, match.index).split('\n').length;
      errors.push(`${name}:${line}: arbitrary z-index "${val}" (use var(--z-*) from tokens.css or local 0/1/2)`);
    }
  }
  if (!css.includes('prefers-reduced-motion: reduce')) {
    errors.push(`${name}: missing @media (prefers-reduced-motion: reduce) guardrail`);
  }
  if (!css.includes(':focus-visible')) {
    errors.push(`${name}: missing :focus-visible keyboard focus styling`);
  }
}

// Icon system & Anti-Slop Emoji check
if (!iconsTs.includes('viewBox="0 0 24 24"') || !iconsTs.includes('stroke-width="1.5"')) {
  errors.push('src/ui/icons.ts: must enforce unified viewBox="0 0 24 24" and stroke-width="1.5"');
}

const emojiRegex = /[\p{Extended_Pictographic}\p{Emoji_Presentation}\u20e3]/u;
const uiFiles = ['src/interaction/HandController.ts'];
for (const file of readdirSync(resolve(root, 'src/ui'))) {
  if (file.endsWith('.ts')) uiFiles.push(`src/ui/${file}`);
}
for (const name of uiFiles) {
  const src = read(name);
  const match = src.match(emojiRegex);
  if (match) {
    errors.push(`${name}: forbidden Emoji "${match[0]}" found in UI code (use SVG icons from icons.ts)`);
  }
}

// Stylesheet modularity ceilings
const hudLines = hudCss.split('\n').length - Number(hudCss.endsWith('\n'));
const theaterLines = theaterCss.split('\n').length - Number(theaterCss.endsWith('\n'));
if (hudLines > 1500) {
  errors.push(`hud.css: ${hudLines} lines exceeds 1500-line budget`);
}
if (theaterLines > 450) {
  errors.push(`theater.css: ${theaterLines} lines exceeds 450-line budget`);
}

if (errors.length) {
  console.error('DLS check FAILED:\n' + errors.map((e) => `  x ${e}`).join('\n'));
  process.exit(1);
}

console.log(
  `Starfall DLS v4.2 check PASS (${hudLines} lines hud.css, ${theaterLines} lines theater.css, ${uiFiles.length} UI files, zero emojis)`
);
