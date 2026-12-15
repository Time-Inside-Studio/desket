const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createLazyValidators } = require('../../dist/runtime/platform/lazy-validators.cjs');

test('schema validators compile only on first access and retain validation errors', () => {
  let instances = 0;
  const compiled = [];
  const schemas = Object.freeze({ first: Object.freeze({ id: 'first' }), second: Object.freeze({ id: 'second' }) });
  const validators = createLazyValidators(schemas, () => {
    instances++;
    return {
      compile(schema) {
        compiled.push(schema.id);
        const validate: any = value => {
          validate.errors = value === schema.id ? null : [{ keyword: 'const' }];
          return validate.errors === null;
        };
        return validate;
      },
    };
  });
  assert.deepEqual(Object.keys(validators), ['first', 'second']);
  assert.equal(instances, 0);
  assert.equal(validators.first('first'), true);
  assert.equal(validators.first('wrong'), false);
  assert.deepEqual(validators.first.errors, [{ keyword: 'const' }]);
  assert.deepEqual(compiled, ['first']);
  assert.equal(validators.second('second'), true);
  assert.equal(instances, 1);
  assert.deepEqual(compiled, ['first', 'second']);
  assert.equal(Object.hasOwn(validators, 'toString'), false);
});

test('frozen platform schemas preserve validation results on first use', () => {
  const contracts = require('../../dist/runtime/platform/contracts.cjs');
  assert.equal(Object.isFrozen(contracts.schemas), true);
  assert.equal(contracts.is('name', 'sample.role'), true);
  assert.equal(contracts.is('name', 'sample.😀'), false);
  assert.equal(contracts.is('name', 'x.' + 'a'.repeat(99)), false);
  assert.throws(() => contracts.is('toString', 'x'), /Unknown platform schema/);
  const validation = require('../../dist/runtime/validation.cjs');
  assert.throws(() => validation.assert('image', { baseUrl: '😀'.repeat(251), model: 'ok' }, 'invalid'), error =>
    error.validation.schema === 'image' && error.validation.issues.some(issue => issue.keyword === 'maxCodeUnits'));
  assert.equal(validation.is('image', { baseUrl: '😀'.repeat(250), model: 'ok' }), true);
});
