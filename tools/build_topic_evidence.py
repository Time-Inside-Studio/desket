"""Export cited multilingual topic evidence locally, including complete message groups."""
import csv
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT.parent / 'ExampleSource/ExampleSource_win/data/Message.csv'
TOPIC = ROOT / 'docs/canon-topics/01-身份与自我认同.md'
OUTPUT = ROOT / 'assets/canon-topics/identity-evidence.json'
LANGS = {'ja': '日本語', 'zhHans': '簡体', 'zhHant': '繁体', 'en': '英語'}
REVIEWED = ['Message_11_5_0', 'Message_12_14_11', 'Message_13_5_0',
            'Message_18_5_10', 'Message_20_13_10', 'Message_33_7_0']


def build():
    doc = TOPIC.read_text(encoding='utf-8')
    cited = sorted(set(re.findall(r'`(Message_\d+_\d+_\d+_\d+)`', doc)))
    with SOURCE.open(encoding='utf-8-sig', newline='') as stream:
        raw = list(csv.DictReader(stream))
    continuations = {row['メッセージID']: row for row in raw if row['メッセージID'].endswith('_')}
    groups = {group: [] for group in REVIEWED}
    for row in raw:
        identifier = row['メッセージID']
        if identifier.endswith('_'):
            continue
        group = identifier.rsplit('_', 1)[0]
        if group not in groups:
            continue
        extra = continuations.get(identifier + '_', {})
        ids = [identifier]
        if any(extra.get(column, '').strip() for column in [*LANGS.values(), '韓国語']):
            ids.append(identifier + '_')
        item = {'id': identifier, 'actor': row['キャラ'], 'sourceIds': ids}
        for key, column in LANGS.items():
            item[key] = row[column] + ('\n' + extra[column] if extra.get(column, '').strip() else '')
        groups[group].append(item)
    indexed = {row['id']: row for lines in groups.values() for row in lines}
    missing = set(cited) - indexed.keys()
    if missing:
        raise ValueError(f'Missing citations: {sorted(missing)}')
    data = {'version': 1, 'topic': 'identity-and-self-understanding',
            'readerAssumption': 'completed-game; spoilers allowed; exclusive outcomes not merged',
            'runtimeIntegrated': False, 'source': 'local ExampleSource_win/data/Message.csv',
            'sourceSha256': hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
            'document': str(TOPIC.relative_to(ROOT)).replace('\\', '/'),
            'documentSha256': hashlib.sha256(TOPIC.read_bytes()).hexdigest(),
            'review': {'completeZhHansGroups': REVIEWED,
                       'japaneseReview': 'Key identity, family, work and first-relationship statements; not every translation.',
                       'eventConditionsReconstructed': False,
                       'note': 'CSV order is not proof of a single route. Preserve speaker labels and uncertainty.'},
            'citedIds': cited, 'citations': [indexed[identifier] for identifier in cited],
            'sceneTranscripts': groups}
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Topic evidence: {len(cited)} citations, {len(groups)} groups, {len(indexed)} messages. No network/model calls.')
    return data


if __name__ == '__main__':
    build()
