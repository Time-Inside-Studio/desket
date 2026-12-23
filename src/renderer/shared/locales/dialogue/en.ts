const catalog = {
  'dialogue-screen-edge-interactions-all-outfits': 'Screen-edge interactions / All outfits',
  'dialogue-worksite': 'Worksite',
  'dialogue-worksite-break-room': 'Worksite break room',
  'dialogue-home': 'Home',
  'dialogue-festival': 'Festival',
  'dialogue-bathroom': 'Bathroom',
  'dialogue-helmet': 'Helmet',
  'dialogue-helmet-off': 'Helmet off',
  'dialogue-message': '{{scene}} / {{outfit}}{{helmet}} / {{pose}}',
  'dialogue-generate-for': 'Generate for {{name}}',
  'dialogue-daily-count-for': 'Daily count for {{combo}}, {{part}}',
  'dialogue-select-dialogue-for': 'Select dialogue for {{part}}',
  'dialogue-special-once-only': 'Special / Once only',
  'dialogue-daily-rotation': 'Daily rotation',
  'dialogue-today-s-model-candidate': "Today's model candidate",
  'dialogue-local-dialogue-library': 'Local dialogue library',
  'dialogue-triggered': 'Triggered',
  'dialogue-legacy-dialogue-original-text-retained': 'Legacy dialogue (original text retained)',
  'dialogue-source-consistency-check-failed-the-original-can-be-retained-but-it-will-not-play-automatically':
    'Source consistency check failed: {{reason}}. The original can be retained, but it will not play automatically.',
  'dialogue-there-is-an-unsaved-draft': 'There is an unsaved draft.',
  'dialogue-using-manual-dialogue': 'Using manual dialogue.',
  'dialogue-using-built-in-default-dialogue': 'Using built-in default dialogue.',
  'dialogue-could-not-read-local-dialogue': 'Could not read local dialogue.',
  'dialogue-default-dialogue-restored-for-this-item': 'Default dialogue restored for this item.',
  'dialogue-saved-all-outfits-share-this-dialogue': 'Saved. All outfits share this dialogue.',
  'dialogue-saved-the-current-combination-takes-effect-immediately':
    'Saved. The current combination takes effect immediately.',
  'dialogue-save-failed-the-draft-was-kept': 'Save failed. The draft was kept.',
  'dialogue-selected': '{{count}} selected',
  'dialogue-combinations-selected-up-to-lines-requests-per-day-up-to-output-tokens-plus-input':
    '{{combos}} combinations selected; up to {{count}} lines / {{batches}} requests per day (up to {{tokens}} output tokens, plus input). {{dirty}}',
  'dialogue-there-are-unsaved-changes': 'There are unsaved changes.',
  'dialogue-dialogue-changes-saved-special-lines-already-triggered-will-not-trigger-again':
    'Dialogue changes saved. Special lines already triggered will not trigger again.',
  'dialogue-entries-page': '{{total}} entries / Page {{page}} / {{pages}}',
  'dialogue-the-dialogue-library-is-temporarily-unavailable': 'The dialogue library is temporarily unavailable.',
  'dialogue-operation-failed-try-again': 'Operation failed. Try again.',
  'dialogue-settings-saved-if-a-plan-already-exists-for-today-new-combinations-and-counts-take-effect-tomorrow':
    'Settings saved. If a plan already exists for today, new combinations and counts take effect tomorrow.',
  'dialogue-save-the-generation-scope-and-daily-counts-before-generating-candidates':
    'Save the generation scope and daily counts before generating candidates.',
  'dialogue-today-s-plan-checked-completed-batches-will-not-be-generated-again':
    "Today's plan checked. Completed batches will not be generated again.",
  'dialogue-dialogue-library-updated-trigger-records-for-special-lines-are-retained':
    'Dialogue library updated. Trigger records for special lines are retained.',
  'dialogue-not-started-today': 'Not started today',
  'dialogue-generating-candidates': 'Generating candidates',
  'dialogue-paused': 'Paused',
  'dialogue-today-s-plan-created': "Today's plan created",
  'dialogue-awaiting-generation': 'Awaiting generation',
  'dialogue-batches-today-s-candidates-retained':
    "{{day}} / {{status}} / Batches {{completed}}/{{jobs}} / Today's candidates {{drafts}} / Retained {{retained}}",
} as const;

export default catalog;
