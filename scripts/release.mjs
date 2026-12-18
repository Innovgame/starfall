import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const categories = new Set(['Added', 'Changed', 'Deprecated', 'Removed', 'Fixed', 'Security']);

function compare(a, b) {
  const right = b.split('.');
  for (const [i, part] of a.split('.').entries()) {
    const diff = BigInt(part) - BigInt(right[i]);
    if (diff) return Math.sign(Number(diff));
  }
  return 0;
}

export function inspectRelease({ version, lock, changelog }, requested) {
  if (!versionPattern.test(version) || lock.version !== version || lock.packages?.['']?.version !== version) {
    throw Error('package.json 与 package-lock.json 必须使用相同的 X.Y.Z 版本');
  }
  const [, heading, pending, ...history] = changelog.replaceAll('\r\n', '\n').split(/^## (.+)$/m);
  if (heading !== '[Unreleased]') throw Error('首节必须是 ## [Unreleased]');
  let latest;
  let previous;
  for (let i = 0; i < history.length; i += 2) {
    const match = /^\[([^\]]+)\] - (\d{4}-\d{2}-\d{2})$/.exec(history[i]);
    if (!match || !versionPattern.test(match[1]) || !Number.isFinite(Date.parse(match[2])) ||
        new Date(match[2]).toISOString().slice(0, 10) !== match[2]) {
      throw Error('历史版本标题应为 ## [X.Y.Z] - YYYY-MM-DD：' + history[i]);
    }
    const current = match[1];
    if (previous && compare(current, previous) >= 0) throw Error('历史版本必须倒序且不重复');
    latest ??= current;
    previous = current;
  }
  if (latest && compare(version, latest) < 0) throw Error('包版本低于已发布版本');
  const notes = pending.trim();
  const [intro, ...sections] = notes.split(/^### (.+)$/m);
  if (intro.trim()) throw Error('Unreleased 仅放分类和变更条目');
  const seen = new Set();
  for (let i = 0; i < sections.length; i += 2) {
    const category = sections[i];
    if (!categories.has(category) || seen.has(category) || !/^- \S/m.test(sections[i + 1])) {
      throw Error('分类无效、重复或缺少条目：' + category);
    }
    seen.add(category);
  }
  if (requested !== undefined) {
    if (requested !== version) throw Error('指定的发布版本必须与 package.json 一致');
    if (version === latest) throw Error('该版本已归档，请先递增版本号');
    if (!notes) throw Error('Unreleased 为空，不能发布');
  }
  return notes;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  const changelog = readFileSync('CHANGELOG.md', 'utf8');
  const preview = process.argv[2] === '--notes';
  const notes = inspectRelease({ version, lock, changelog }, preview ? process.argv[3] ?? version : undefined);
  console.log(preview ? notes : `Starfall v${version} · 版本与更新日志检查通过`);
}
