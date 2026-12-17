import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { otherTarget } from '../src/appearance/actor.cts';

test('role names are matched as distinct targets when they overlap', () => {
  assert.equal(otherTarget('小明穿上外套', { characterName: '小明', otherNames: ['明'] }), false);
  assert.equal(otherTarget('小明请明穿上外套', { characterName: '小明', otherNames: ['明'] }), true);
  assert.equal(otherTarget('小明穿上外套', { characterName: '明', otherNames: ['小明'] }), true);
  assert.equal(otherTarget('明穿上外套', { characterName: '小明', otherNames: ['明'] }), true);
});

test('role names and dialogue use the same Unicode normalization', () => {
  assert.equal(otherTarget('Ａ换衣服', { characterName: 'A', otherNames: ['Ａ'] }), false);
  assert.equal(otherTarget('Ｂ换衣服', { characterName: 'A', otherNames: ['B'] }), true);
  assert.equal(otherTarget('普通对话', { otherNames: ['', null, 1] }), false);
});
