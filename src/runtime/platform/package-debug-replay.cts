const { createHash }: typeof import('node:crypto') = require('node:crypto');

type Fields = Record<string, any>;
type Execute = (name: string, input: Fields) => Promise<any>;
const allowed = new Set(['inspect_context', 'send_message', 'trigger_interaction', 'set_context', 'sample_appearance', 'list_voices', 'verify_shared_core', 'group_test']);
const keys = ['evidenceIds', 'excludedEvidenceIds', 'worldbookIds', 'excludedWorldbookIds', 'storyEntryIds', 'excludedStoryEntryIds', 'storyEventIds', 'excludedStoryEventIds', 'relationship', 'textIncludes', 'textExcludes', 'validationStatus', 'emotion', 'applied', 'assetIds', 'voiceIds'];
function need(condition: unknown, message: string) { if (!condition) throw Error(message); }
function record(value: unknown): value is Fields { return !!value && typeof value === 'object' && !Array.isArray(value); }
function summary(trace: Fields) {
  return {
    evidenceIds: trace.evidenceIds || trace.reply?.sourceIds || [], worldbookIds: trace.diagnostics?.worldbook?.entryIds || [],
    storyEntryIds: trace.story?.entryIds || [], storyEventIds: trace.story?.eventIds || [], relationship: trace.story?.context?.relationship,
    text: trace.reply?.text, validationStatus: trace.validation?.status, emotion: trace.reply?.emotion || trace.reply?.expression || trace.reply?.presentation?.[0]?.emotion || trace.face?.emotion,
    applied: trace.reply?.applied, assetIds: trace.layers?.map((layer: Fields) => layer.id) || [], voiceIds: trace.voices?.map((voice: Fields) => voice.id) || [],
    promptHash: trace.prompt ? createHash('sha256').update(JSON.stringify(trace.prompt)).digest('hex') : undefined,
  };
}
function assertions(expect: Fields, actual: Fields) {
  const failures: { field: string; expected: unknown; actual: unknown }[] = [];
  for (const [field, expected] of Object.entries(expect)) {
    const excluded = field.startsWith('excluded');
    const key = excluded ? field[8].toLowerCase() + field.slice(9) : field;
    const value = actual[key];
    let pass: boolean;
    if (field === 'textIncludes' || field === 'textExcludes') {
      pass = typeof actual.text === 'string' && expected.every((text: string) => actual.text.includes(text) === (field === 'textIncludes'));
    } else if (Array.isArray(expected)) {
      pass = Array.isArray(value) && expected.every(item => value.includes(item) !== excluded);
    } else pass = JSON.stringify(expected) === JSON.stringify(value);
    if (!pass) failures.push({ field, expected, actual: field.startsWith('text') ? actual.text : value });
  }
  return failures;
}

function validateSuite(value: unknown) {
  need(record(value) && value.version === 1 && Array.isArray(value.cases) && value.cases.length > 0 && value.cases.length <= 32, 'Expected a version 1 suite with 1–32 cases');
  const suite = value as Fields, ids = new Set();
  let requests = 0;
  for (const row of suite.cases) {
    need(record(row) && typeof row.id === 'string' && /^[a-zA-Z0-9._-]{1,100}$/.test(row.id) && !ids.has(row.id) && Array.isArray(row.steps) && row.steps.length > 0 && row.steps.length <= 12, 'Invalid or duplicate test case');
    ids.add(row.id); need(row.context === undefined || record(row.context), 'Invalid test context');
    for (const step of row.steps) {
      need(record(step) && allowed.has(step.tool) && (step.args === undefined || record(step.args)) && (step.expect === undefined || record(step.expect)), 'Invalid test step');
      if (step.tool === 'send_message' || step.tool === 'group_test' && step.args?.generate) requests += step.tool === 'group_test' ? 4 : 1;
      for (const [field, expected] of Object.entries(step.expect || {})) {
        need(keys.includes(field), 'Unknown test assertion: ' + field);
        if (field.endsWith('Ids') || field === 'textIncludes' || field === 'textExcludes') need(Array.isArray(expected) && expected.length <= 100 && expected.every(item => typeof item === 'string'), 'Invalid list assertion: ' + field);
      }
    }
  }
  need(requests <= 40, 'Suite exceeds the model request limit');
  return suite;
}

async function replay(value: unknown, execute: Execute, reset: () => void, signal: AbortSignal, baseline?: Fields) {
  const suite = validateSuite(value), cases = [];
  for (const row of suite.cases) {
    if (signal.aborted) throw Error('Replay cancelled');
    reset();
    const steps = [];
    try {
      if (row.context) await execute('set_context', row.context);
      for (const step of row.steps) {
        if (signal.aborted) throw Error('Replay cancelled');
        const trace = await execute(step.tool, step.args || {}), actual = summary(trace), failures = assertions(step.expect || {}, actual);
        steps.push({ tool: step.tool, passed: failures.length === 0, actual, failures });
      }
    } catch (error) { if (signal.aborted) throw error; steps.push({ passed: false, error: (error as Error).message }); }
    cases.push({ id: row.id, passed: steps.every(step => step.passed), steps });
  }
  const previous = new Map<string, Fields>(Array.isArray(baseline?.cases) ? baseline.cases.map((row: Fields) => [row.id, row]) : []);
  const comparison = baseline ? cases.map(row => {
    const before = previous.get(row.id);
    return { id: row.id, previousPassed: before?.passed, passed: row.passed, changedSteps: row.steps.flatMap((step, index) => JSON.stringify(step) === JSON.stringify(before?.steps?.[index]) ? [] : [index]) };
  }) : undefined;
  return { version: 1, passed: cases.every(row => row.passed), passedCount: cases.filter(row => row.passed).length, total: cases.length, cases, comparison };
}

module.exports = { replay, validateSuite };
