import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectRelease } from './release.mjs';

const version = '1.10.0';
const notes = '### Added\n\n- 直接选择阵型。';
const archive = '## [1.9.0] - 2026-12-01\n\n### Fixed\n\n- 旧条目。';
const input = {
  version, lock: { version, packages: { '': { version } } },
  changelog: `# 更新日志\n\n## [Unreleased]\n\n${notes}\n\n${archive}`,
};

test('release includes only pending changes, with numeric version ordering', () => {
  assert.equal(inspectRelease(input, version), notes);
  assert.equal(inspectRelease({ ...input, changelog: input.changelog.replaceAll('\n', '\r\n') }, version), notes);
});

test('routine builds accept an empty section after release; republishing fails', () => {
  const archived = { ...input, changelog: input.changelog.replace(notes, `## [${version}] - 2026-12-02\n\n${notes}`) };
  assert.equal(inspectRelease(archived), '');
  assert.throws(() => inspectRelease(archived, version), /已归档/);
  assert.throws(() => inspectRelease({ ...input, changelog: input.changelog.replace(notes, '') }, version), /为空/);
});

test('reject mismatched versions, invalid dates and ambiguous or empty sections', () => {
  assert.throws(() => inspectRelease(input, '1.10.1'), /指定/);
  assert.throws(() => inspectRelease({ ...input, lock: { ...input.lock, packages: {} } }), /package-lock/);
  for (const [from, to] of [['Added', 'New'], [notes, '### Fixed'], ['12-01', '02-30'],
    [archive, `## [Unreleased]\n${notes}`], [archive, `${archive}\n${archive}`]]) {
    assert.throws(() => inspectRelease({ ...input, changelog: input.changelog.replace(from, to) }, version));
  }
});
