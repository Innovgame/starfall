import assert from 'node:assert/strict';
import { galaFrameSeconds, NewYearFormations } from '../src/scene/NewYearFormations.ts';

for (const fps of [10, 15, 20, 30, 60]) {
  const poses = [];
  const show = new NewYearFormations((_, text) => poses.push(text));
  const advance = seconds => {
    for (let frame = 0; frame < Math.round(seconds * fps); frame++) show.update(galaFrameSeconds(1000 / fps));
  };
  const expectTransition = (seconds, before, after) => {
    advance(seconds - 1 / fps);
    assert.equal(show.text, before);
    advance(1 / fps);
    assert.equal(show.text, after);
  };

  show.opening();
  expectTransition(8, '星穹宫灯', '新年快乐');
  expectTransition(8, '新年快乐', '2027');
  expectTransition(12, '2027', 'HAPPY NEW YEAR');
  expectTransition(8, 'HAPPY NEW YEAR', '星穹宫灯');

  show.choose(2);
  advance(14);
  const count = poses.length;
  show.choose(2);
  assert.equal(poses.length, count, 'renewing a shot must not restart its morph');
  expectTransition(15, '2027', 'HAPPY NEW YEAR');
  expectTransition(8, 'HAPPY NEW YEAR', '星穹宫灯');

  show.setBlessing('  万事如意  ');
  show.next();
  advance(4);
  show.startShow();
  expectTransition(8, '万事如意', '2027');
  advance(6.5);
  assert.equal(show.text, '2027', 'year stays visible through the end of the salvo');
  show.choose(3);
  show.opening();
  expectTransition(8, '星穹宫灯', '万事如意');
  console.log('PASS new year timing, manual renewal, salvo and replay at', fps, 'fps');
}
