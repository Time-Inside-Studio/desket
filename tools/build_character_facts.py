"""Export only curated facts and their multilingual local evidence, never the full script."""
import csv
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT.parent / 'ExampleSource/ExampleSource_win/data/Message.csv'
PROFILE = ROOT / 'assets/character-profile.json'
OUTPUT = ROOT / 'assets/character-facts.json'
DOCUMENT = ROOT / 'docs/示例角色履历与关系事实.md'
LANGS = {'ja': '日本語', 'zhHans': '簡体', 'zhHant': '繁体', 'en': '英語'}


def build():
    profile = json.loads(PROFILE.read_text(encoding='utf-8'))
    with SOURCE.open(encoding='utf-8-sig', newline='') as stream:
        raw = list(csv.DictReader(stream))
    by_id = {row['メッセージID']: row for row in raw}
    facts = profile['canonFacts']
    assert len({fact['id'] for fact in facts}) == len(facts)
    evidence = {}
    for fact in facts:
        assert fact['sourceIds'], fact['id']
        for stage in fact.get('relationshipStages', {}).values():
            assert stage['sourceIds'] and set(stage['sourceIds']) <= set(fact['sourceIds']), fact['id']
        for identifier in fact['sourceIds']:
            row = by_id[identifier]
            extra = by_id.get(identifier + '_', {})
            ids = [identifier]
            if any(extra.get(column, '').strip() for column in [*LANGS.values(), '韓国語']):
                ids.append(identifier + '_')
            evidence[identifier] = {
                'id': identifier, 'actor': row['キャラ'], 'sourceIds': ids,
                **{key: row[column] + ('\n' + extra[column] if extra.get(column, '').strip() else '')
                   for key, column in LANGS.items()}}
    lines = ['# 示例角色履历与关系事实', '',
             '本地原作定向核对后接入聊天的短事实。事实不等于口吻样例；人员资料、他人观察与示例角色自述保留各自来源。', '',
             profile['referenceTime']['policy'], profile['referenceTime']['characterMemory'], '',
             '## 使用边界', '',
             '- 核心事实先于口癖进入提示；完整摘要上限3200字符，原句证据上限8条、2800字符。',
             '- 桌宠默认示例角色线结局同居后：主角已毕业、示例角色已见过主角母亲，两人以结婚为前提交往并开始同居，尚未正式结婚。用户承接主角身份，不据此推断现实个人信息。',
             '- 用户偏好、错误旧回复和现实日期不改写原作或上述固定前情；没有好感数值或阶段解锁。',
             '- 年龄、工龄、入行年龄、出师耗时与相识时长是不同的量。未明说的相识年份不拿工龄硬补。',
             '- 成人、酒后、互斥关系与特殊记忆按各自条件；不新增道德化过滤。',
             '- 自动检查只覆盖明确已知矛盾，不保证任意新句完全无OOC。', '']
    indexed = {fact['id']: fact for fact in facts}
    research_documents = []
    for topic in profile.get('topicCoverage', []):
        document = ROOT / topic['document']
        for section in topic['sections']:
            assert section['factIds'] and all(identifier in indexed for identifier in section['factIds'])
        research_documents.append({**topic, 'sha256': hashlib.sha256(document.read_bytes()).hexdigest()})
    for section, identifiers in profile['factSections'].items():
        lines += ['## ' + section, '']
        if section == '说话方式':
            lines += ['- ' + rule['text'] + ' 来源：' + ', '.join(rule['sourceIds']) for rule in profile['styleRules']]
        else:
            for identifier in identifiers:
                fact = indexed[identifier]
                lines += ['### ' + identifier, '', fact['text'], '',
                          f"证据性质：{fact['evidenceKind']}；精确程度：{fact['precision']}；单位：{fact['unit']}。",
                          'sourceIds：' + ', '.join(fact['sourceIds']), '']
                for stage, details in fact.get('relationshipStages', {}).items():
                    lines += [f"{'早期回忆' if stage == 'early' else '当前后期'}回退（事实改写，非原作引文）：" + details.get('answer', fact['answer']),
                              'sourceIds：' + ', '.join(details['sourceIds']), '']
        lines.append('')
    lines += ['## 专题接入清单', '', '完整研究保留在本地；每节以事实条目及共享生成规则接入，不将分析全文作为角色台词。', '']
    for topic in research_documents:
        lines += ['### ' + topic['document'], '']
        lines += [f"- {section['section']}. {section['title']}：" + ', '.join(section['factIds'])
                  for section in topic['sections']]
        lines.append('')
    DOCUMENT.write_text('\n'.join(lines) + '\n', encoding='utf-8')
    data = {
        'version': 1, 'runtimeIntegrated': True,
        'referenceTime': profile['referenceTime'],
        'sourceSha256': hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
        'profileSha256': hashlib.sha256(PROFILE.read_bytes()).hexdigest(),
        'document': str(DOCUMENT.relative_to(ROOT)).replace('\\', '/'),
        'documentSha256': hashlib.sha256(DOCUMENT.read_bytes()).hexdigest(),
        'facts': facts, 'evidence': evidence,
        'generationPolicy': profile.get('generationPolicy', {}),
        'researchDocuments': research_documents,
        'note': 'Evidence speakers remain distinct; personnel records are facts, not ExampleCharacter voice samples. '
                'Completed-game reader knowledge does not merge routes or restore character memories.'}
    OUTPUT.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Exported {len(facts)} facts, {len(evidence)} sources. No network/model calls.')


if __name__ == '__main__':
    build()
