type GraphName = {
  name: string;
  localizedNames?: Record<string, string>;
  userNameOverride?: boolean;
  profileEdit?: { fields?: { name?: string } };
};

export function localizedGraphName(item: GraphName, language: string) {
  if (item.userNameOverride || item.profileEdit?.fields?.name) return item.name;
  const names = item.localizedNames;
  return names && Object.hasOwn(names, language) && names[language] ? names[language] : item.name;
}

import type { GraphSelector, GraphTranslate } from './graph-text';
type Translate = GraphTranslate;

// These summaries are produced by the graph service; unrecognized text may
// come from a package or an error and keeps its original spelling.
export function localizedGraphNotice(source: string | undefined, translate: Translate) {
  if (!source) return '';
  const exact: Record<string, GraphSelector> = {
    '仅展示当前分类已安装角色及其资源包已收录人物；不是完整原作人物名单。': ($) =>
      $[
        'graph-only-installed-characters-and-people-included-in-their-packages-are-shown-this-is-not-a-complete-list-of-the-original-cast'
      ],
    '原作资料仍待语义与条件核对。 已开启剧透资料。': ($) =>
      $['graph-the-meaning-and-conditions-of-source-material-still-need-review-spoilers-are-enabled'],
    '当前安装仅提供角色包内的人物资料。': ($) =>
      $['graph-the-current-installation-only-provides-character-information-from-installed-packages'],
    '原作全量语料已索引；说话者标签及剧情条件仍有待核对项，不代表全原作语义或条件已还原。 已开启剧透资料。': ($) =>
      $[
        'graph-the-full-source-corpus-is-indexed-speaker-labels-and-story-conditions-still-need-review-and-the-original-meaning-and-conditions-are-not-fully-reconstructed-spoilers-are-enabled'
      ],
    '原作全量语料已索引；说话者标签及剧情条件仍有待核对项，不代表全原作语义或条件已还原。 剧透资料默认隐藏。': ($) =>
      $[
        'graph-the-full-source-corpus-is-indexed-speaker-labels-and-story-conditions-still-need-review-and-the-original-meaning-and-conditions-are-not-fully-reconstructed-spoilers-are-hidden-by-default'
      ],
  };
  if (Object.hasOwn(exact, source)) return translate(exact[source]);
  const coverage =
    /^原作资料仍待语义与条件核对。 已显示基础关系；另有(\d+)条原作关系说明及(\d+)条本地关系、(\d+)项资料因剧透隐藏。$/.exec(
      source,
    );
  if (coverage)
    return translate(
      ($) =>
        $[
          'graph-the-meaning-and-conditions-of-source-material-still-need-review-basic-relationships-are-shown-source-relationships-local-relationships-and-details-are-hidden-as-spoilers'
        ],
      { relations: coverage[1], local: coverage[2], details: coverage[3] },
    );
  const patterns: Array<[RegExp, GraphSelector, string]> = [
    [
      /^(\d+) 项本地人物编辑待复核，请查看顶部入口$/,
      ($) => $['graph-local-character-edits-need-review-open-the-review-panel-above'],
      'count',
    ],
    [
      /^(\d+)项本地关系身份待复核，旧内容仍保留。$/,
      ($) => $['graph-local-relationship-identities-need-review-existing-content-is-retained'],
      'count',
    ],
    [
      /^(.+)：资料不可读取，保留空资料人物节点$/,
      ($) => $['graph-information-could-not-be-read-an-empty-character-node-is-retained'],
      'name',
    ],
    [/^(.+)：事实资料版本冲突，显示 facts。$/, ($) => $['graph-fact-versions-conflict-facts-is-displayed'], 'name'],
    [
      /^(.+)：事实入口无法读取，显示包内兼容资料。$/,
      ($) => $['graph-the-facts-entry-could-not-be-read-compatible-package-data-is-displayed'],
      'name',
    ],
    [
      /^(.+)的旧位置存在冲突，两份位置均已保留；当前使用统一身份位置。$/,
      ($) => $['graph-has-conflicting-old-positions-both-are-retained-the-unified-identity-position-is-in-use'],
      'name',
    ],
  ];
  for (const [pattern, key, parameter] of patterns) {
    const match = pattern.exec(source);
    if (match) return translate(key, { [parameter]: match[1] });
  }
  return source;
}

// The graph service emits these fixed role descriptions; package-provided roles remain unchanged.
export function localizedGraphRole(source: string, translate: GraphTranslate) {
  const roles: Record<string, GraphSelector> = {
    已安装角色: ($) => $['graph-role-installed'],
    当前桌宠使用者: ($) => $['graph-current-companion-user'],
    原作主人公: ($) => $['graph-original-protagonist'],
    原作主角的母亲: ($) => $['graph-original-protagonist-s-mother'],
    原作人物: ($) => $['graph-source-character'],
  };
  return Object.hasOwn(roles, source) ? translate(roles[source]) : source;
}
