import { strict as assert } from 'node:assert';
import { test } from 'node:test';

const wardrobe = require('../dist/runtime/chat-wardrobe-core.js');

test('wardrobe parsing keeps requests, cancellations and quoted context distinct', () => {
  const names = { casual: '便服', work: '工服' };
  assert.deepEqual(wardrobe.interpret('请换上@便服', names), { kind: 'outfit', outfit: 'casual', name: '便服' });
  assert.equal(wardrobe.interpret('明天换上@便服', names), null);
  assert.equal(wardrobe.interpret('换上@便服，还是不要便服', names), null);
  assert.equal(wardrobe.interpret('“换上@便服”', names), null);
  assert.deepEqual(wardrobe.interpret('换上@不存在', names), { kind: 'unknown' });
  assert.deepEqual(wardrobe.interpret('换上@便服，换上@工服', names), { kind: 'multiple' });
});

test('wardrobe suggestions preserve localized search and insertion text', () => {
  assert.equal(wardrobe.matchesOption('casual', '便服', 'coat', 'Coat'), true);
  assert.equal(wardrobe.matchesOption('casual', '便服', '休闲', undefined), true);
  assert.equal(wardrobe.insertionFor('请换上'), '');
  assert.equal(wardrobe.insertionFor('你好'), '，换上');
  assert.equal(wardrobe.insertionFor('你好，'), '换上');
  assert.deepEqual(wardrobe.outfits({ outfitNames: { casual: '便服', work: '工服' }, restrictedOutfits: ['work'] }), {
    casual: '便服',
  });
});
