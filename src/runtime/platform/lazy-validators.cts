'use strict';

function createLazyValidators(schemas, createAjv) {
  let ajv;
  const validators = Object.create(null);
  for (const [name, schema] of Object.entries(schemas)) {
    let validate;
    Object.defineProperty(validators, name, {
      enumerable: true,
      get() {
        if (!validate) {
          ajv ||= createAjv();
          validate = ajv.compile(schema);
        }
        return validate;
      },
    });
  }
  return validators;
}

module.exports = { createLazyValidators };
