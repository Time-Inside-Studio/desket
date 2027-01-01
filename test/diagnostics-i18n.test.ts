import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInstance } from 'i18next';
import { diagnosticEvents, diagnosticsCatalogs } from '../src/renderer/main/platform/diagnostics-text';

test('diagnostic catalogs share keys and translate event codes in four languages', async () => {
  const languages = ['zh-CN', 'zh-HK', 'zh-TW', 'en'] as const;
  const keys = Object.keys(diagnosticsCatalogs.en).sort();
  for (const language of languages) {
    assert.deepEqual(Object.keys(diagnosticsCatalogs[language]).sort(), keys);
    assert.equal(
      Object.values(diagnosticsCatalogs[language]).every((value) => value.length > 0),
      true,
    );
    assert.equal(
      Object.values(diagnosticsCatalogs[language]).every((value) => !value.includes('·')),
      true,
    );
    if (language !== 'en') {
      assert.equal(
        Object.values(diagnosticsCatalogs[language]).every((value) => !value.endsWith('。')),
        true,
      );
    }
    for (const key of Object.values(diagnosticEvents)) assert.ok(diagnosticsCatalogs[language][key]);
  }
  const i18n = createInstance();
  await i18n.init({
    resources: Object.fromEntries(
      languages.map((language) => [language, { diagnostics: diagnosticsCatalogs[language] }]),
    ),
    lng: 'zh-CN',
    fallbackLng: 'zh-CN',
    defaultNS: 'diagnostics',
  });
  const titles = { 'zh-CN': '事件时间线', 'zh-HK': '事件時間線', 'zh-TW': '事件時間線', en: 'Event timeline' };
  for (const language of languages) {
    await i18n.changeLanguage(language);
    assert.equal(
      i18n.getFixedT(language, 'diagnostics')(($) => $.timeline),
      titles[language],
    );
  }
  const english = i18n.getFixedT('en', 'diagnostics');
  assert.equal(
    english(($) => $.eventCount, { count: 1 }),
    '1 event',
  );
  assert.equal(
    english(($) => $.eventCount, { count: 2 }),
    '2 events',
  );
  assert.equal(
    english(($) => $.cleared, { count: 1 }),
    'Cleared 1 historical log directory.',
  );
  assert.equal(
    i18n.getFixedT('zh-TW', 'diagnostics')(($) => $.eventCount, { count: 2 }),
    '包含 2 個事件',
  );
  const requiredExportKeys = [
    'exportModelBodies',
    'exportModelBodiesConfirmTitle',
    'exportModelBodiesPrivacyWarning',
    'exportModelBodiesConfirmDesc',
    'exportSelectedCount',
    'exportSelectAttemptLabel',
    'exportSideRequest',
    'exportSideResponse',
    'exportSideUnsafe',
    'exportSideEmpty',
    'exportClearSelection',
    'exportChooseSaveLocation',
    'exportInspectPreview',
    'exportModelBodiesSuccess',
    'exportModelBodiesSavedCleanupFailed',
    'exportModelBodiesCancelled',
    'exportSelectionInvalidated',
    'exportFileExists',
    'exportWriteFailed',
    'exportCleanupFailed',
    'exportInProgress',
    'exportWindowUntrusted',
  ] as const;
  for (const language of languages) {
    for (const key of requiredExportKeys) {
      assert.ok(diagnosticsCatalogs[language][key], `missing ${key} in ${language}`);
    }
  }
  assert.equal(
    english(($) => $.exportSelectedCount, { count: 1 }),
    '1 attempt selected',
  );
  assert.equal(
    english(($) => $.exportSelectedCount, { count: 3 }),
    '3 attempts selected',
  );
  assert.equal(
    english(($) => $.exportModelBodiesSuccess, { count: 1 }),
    'Exported bodies for 1 attempt.',
  );
  assert.equal(
    english(($) => $.exportModelBodiesSuccess, { count: 2 }),
    'Exported bodies for 2 attempts.',
  );
  assert.equal(
    english(($) => $.exportModelBodiesSavedCleanupFailed, { count: 1 }),
    'Exported bodies for 1 attempt and saved the file; no need to export again. Temporary staging cleanup failed, so check the destination folder.',
  );
  assert.equal(
    english(($) => $.exportModelBodiesSavedCleanupFailed, { count: 2 }),
    'Exported bodies for 2 attempts and saved the file; no need to export again. Temporary staging cleanup failed, so check the destination folder.',
  );
  for (const language of ['zh-CN', 'zh-HK', 'zh-TW'] as const) {
    for (const count of [1, 2]) {
      assert.equal(
        i18n.getFixedT(language, 'diagnostics')(($) => $.exportModelBodiesSuccess, { count }),
        language === 'zh-CN' ? `已导出 ${count} 次尝试的模型原文` : `已匯出 ${count} 次嘗試的模型原文`,
      );
    }
    const localized = i18n.getFixedT(language, 'diagnostics')(($) => $.exportModelBodiesSavedCleanupFailed, { count: 2 });
    assert.equal(localized.includes('2'), true);
    assert.equal(localized.includes('·'), false);
    assert.equal(localized.endsWith('。'), false);
  }
  assert.equal(
    diagnosticsCatalogs['zh-CN'].exportModelBodiesConfirmDesc.includes('点击条目仅预览所选内容'),
    true,
  );
  assert.equal(
    diagnosticsCatalogs['zh-HK'].exportModelBodiesConfirmDesc.includes('點擊項目僅預覽所選內容'),
    true,
  );
  assert.equal(
    diagnosticsCatalogs['zh-TW'].exportModelBodiesConfirmDesc.includes('點擊項目僅預覽所選內容'),
    true,
  );
  assert.equal(
    diagnosticsCatalogs.en.exportModelBodiesConfirmDesc.includes('Select an item to preview only the selected sides.'),
    true,
  );
});

test('export notices distinguish possible empty files, partial content and unknown outcomes', () => {
  for (const catalog of Object.values(diagnosticsCatalogs)) {
    assert.match(catalog.exportEmptyPossible, /空文件|空白檔案|empty file/i);
    assert.match(catalog.exportContentPossible, /模型原文|model bodies/i);
    assert.match(catalog.exportContentPossible, /分享|shar/i);
    assert.match(catalog.exportUnknown, /无法确认|無法確認|could not confirm/i);
    for (const message of [catalog.exportEmptyPossible, catalog.exportContentPossible, catalog.exportUnknown]) {
      assert.doesNotMatch(message, /未保留|no partial file/i);
    }
  }
});
