const catalog = {
  'dialogue-screen-edge-interactions-all-outfits': '屏幕邊緣互動 · 所有衣裝通用',
  'dialogue-worksite': '工地',
  'dialogue-worksite-break-room': '工地休息處',
  'dialogue-home': '家中',
  'dialogue-festival': '祭典',
  'dialogue-bathroom': '浴室',
  'dialogue-helmet': '安全帽',
  'dialogue-helmet-off': '摘帽',
  'dialogue-message': '{{scene}} / {{outfit}}{{helmet}} / {{pose}}',
  'dialogue-generate-for': '生成 {{name}}',
  'dialogue-daily-count-for': '{{combo}} {{part}} 每日條數',
  'dialogue-select-dialogue-for': '選擇 {{part}} 台詞',
  'dialogue-special-once-only': '特別 · 僅一次',
  'dialogue-daily-rotation': '日常輪換',
  'dialogue-today-s-model-candidate': '當日模型候選',
  'dialogue-local-dialogue-library': '長期本地語庫',
  'dialogue-triggered': '已觸發',
  'dialogue-legacy-dialogue-original-text-retained': '舊版台詞（原樣保留）',
  'dialogue-source-consistency-check-failed-the-original-can-be-retained-but-it-will-not-play-automatically':
    '原作一致性檢查未通過：{{reason}}。原文可留存，但不會參與自動播放。',
  'dialogue-there-is-an-unsaved-draft': '有未保存草稿。',
  'dialogue-using-manual-dialogue': '正在使用手動台詞。',
  'dialogue-using-built-in-default-dialogue': '正在使用內置默認台詞。',
  'dialogue-could-not-read-local-dialogue': '本地台詞讀取失敗。',
  'dialogue-default-dialogue-restored-for-this-item': '本項已恢復默認。',
  'dialogue-saved-all-outfits-share-this-dialogue': '已保存，所有衣裝共用本項台詞。',
  'dialogue-saved-the-current-combination-takes-effect-immediately': '已保存，當前組合立即生效。',
  'dialogue-save-failed-the-draft-was-kept': '保存失敗，草稿仍保留。',
  'dialogue-selected': '已選 {{count}} 條',
  'dialogue-combinations-selected-up-to-lines-requests-per-day-up-to-output-tokens-plus-input':
    '已選 {{combos}} 個組合，每天最多 {{count}} 條 / {{batches}} 次請求（輸出預算最多 {{tokens}} tokens，另加輸入）。{{dirty}}',
  'dialogue-there-are-unsaved-changes': '有未保存修改。',
  'dialogue-dialogue-changes-saved-special-lines-already-triggered-will-not-trigger-again':
    '台詞修改已保存；已觸發的特別台詞不會重新觸發。',
  'dialogue-entries-page': '共 {{total}} 條 · 第 {{page}} / {{pages}} 頁',
  'dialogue-the-dialogue-library-is-temporarily-unavailable': '台詞庫暫時無法讀取。',
  'dialogue-operation-failed-try-again': '操作失敗，請重試。',
  'dialogue-settings-saved-if-a-plan-already-exists-for-today-new-combinations-and-counts-take-effect-tomorrow':
    '設置已保存；已有今日計劃時，新的組合和條數明日生效。',
  'dialogue-save-the-generation-scope-and-daily-counts-before-generating-candidates':
    '請先保存生成範圍與每日條數，再生成候選。',
  'dialogue-today-s-plan-checked-completed-batches-will-not-be-generated-again':
    '已檢查今日計劃；完成的批次不會重複生成。',
  'dialogue-dialogue-library-updated-trigger-records-for-special-lines-are-retained':
    '台詞庫已更新；特別台詞的已觸發記錄不會被刪除。',
  'dialogue-not-started-today': '今日尚未開始',
  'dialogue-generating-candidates': '正在生成候選',
  'dialogue-paused': '已暫停',
  'dialogue-today-s-plan-created': '今日計劃已建立',
  'dialogue-awaiting-generation': '待生成',
  'dialogue-batches-today-s-candidates-retained':
    '{{day}} · {{status}} · 批次 {{completed}}/{{jobs}} · 當天候選 {{drafts}} · 已保留 {{retained}}',
} as const;

export default catalog;
