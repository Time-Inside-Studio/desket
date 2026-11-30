const catalog = {
  'dialogue-screen-edge-interactions-all-outfits': '屏幕边缘互动 · 所有衣装通用',
  'dialogue-worksite': '工地',
  'dialogue-worksite-break-room': '工地休息处',
  'dialogue-home': '家中',
  'dialogue-festival': '祭典',
  'dialogue-bathroom': '浴室',
  'dialogue-helmet': '安全帽',
  'dialogue-helmet-off': '摘帽',
  'dialogue-message': '{{scene}} / {{outfit}}{{helmet}} / {{pose}}',
  'dialogue-generate-for': '生成 {{name}}',
  'dialogue-daily-count-for': '{{combo}} {{part}} 每日条数',
  'dialogue-select-dialogue-for': '选择 {{part}} 台词',
  'dialogue-special-once-only': '特别 · 仅一次',
  'dialogue-daily-rotation': '日常轮换',
  'dialogue-today-s-model-candidate': '当日模型候选',
  'dialogue-local-dialogue-library': '长期本地语库',
  'dialogue-triggered': '已触发',
  'dialogue-legacy-dialogue-original-text-retained': '旧版台词（原样保留）',
  'dialogue-source-consistency-check-failed-the-original-can-be-retained-but-it-will-not-play-automatically':
    '原作一致性检查未通过：{{reason}}。原文可留存，但不会参与自动播放。',
  'dialogue-there-is-an-unsaved-draft': '有未保存草稿。',
  'dialogue-using-manual-dialogue': '正在使用手动台词。',
  'dialogue-using-built-in-default-dialogue': '正在使用内置默认台词。',
  'dialogue-could-not-read-local-dialogue': '本地台词读取失败。',
  'dialogue-default-dialogue-restored-for-this-item': '本项已恢复默认。',
  'dialogue-saved-all-outfits-share-this-dialogue': '已保存，所有衣装共用本项台词。',
  'dialogue-saved-the-current-combination-takes-effect-immediately': '已保存，当前组合立即生效。',
  'dialogue-save-failed-the-draft-was-kept': '保存失败，草稿仍保留。',
  'dialogue-selected': '已选 {{count}} 条',
  'dialogue-combinations-selected-up-to-lines-requests-per-day-up-to-output-tokens-plus-input':
    '已选 {{combos}} 个组合，每天最多 {{count}} 条 / {{batches}} 次请求（输出预算最多 {{tokens}} tokens，另加输入）。{{dirty}}',
  'dialogue-there-are-unsaved-changes': '有未保存修改。',
  'dialogue-dialogue-changes-saved-special-lines-already-triggered-will-not-trigger-again':
    '台词修改已保存；已触发的特别台词不会重新触发。',
  'dialogue-entries-page': '共 {{total}} 条 · 第 {{page}} / {{pages}} 页',
  'dialogue-the-dialogue-library-is-temporarily-unavailable': '台词库暂时无法读取。',
  'dialogue-operation-failed-try-again': '操作失败，请重试。',
  'dialogue-settings-saved-if-a-plan-already-exists-for-today-new-combinations-and-counts-take-effect-tomorrow':
    '设置已保存；已有今日计划时，新的组合和条数明日生效。',
  'dialogue-save-the-generation-scope-and-daily-counts-before-generating-candidates':
    '请先保存生成范围与每日条数，再生成候选。',
  'dialogue-today-s-plan-checked-completed-batches-will-not-be-generated-again':
    '已检查今日计划；完成的批次不会重复生成。',
  'dialogue-dialogue-library-updated-trigger-records-for-special-lines-are-retained':
    '台词库已更新；特别台词的已触发记录不会被删除。',
  'dialogue-not-started-today': '今日尚未开始',
  'dialogue-generating-candidates': '正在生成候选',
  'dialogue-paused': '已暂停',
  'dialogue-today-s-plan-created': '今日计划已建立',
  'dialogue-awaiting-generation': '待生成',
  'dialogue-batches-today-s-candidates-retained':
    '{{day}} · {{status}} · 批次 {{completed}}/{{jobs}} · 当天候选 {{drafts}} · 已保留 {{retained}}',
} as const;

export default catalog;
