"""Export keyword-discovered scenes and reviewed citations without model calls.

Exported context is not a claim that every scene has been semantically reviewed.
Review ranges and branch labels are maintained in the topic manifest.
"""
import hashlib
import json
import re
from collections import defaultdict

from build_relationship_topic import ROOT, SOURCE, LANG_COLUMNS, classify_actor, load_rows

TOPIC = ROOT / 'docs/canon-topics/03-兽心与思想线.md'
MANIFEST = ROOT / 'assets/canon-topics/worldview-review.json'
OUTPUT = ROOT / 'assets/canon-topics/worldview-evidence.json'
KEYWORDS = re.compile(r'獣心|思想線|兽心|思想线')


def build():
    rows = load_rows()
    by_id = {row['メッセージID']: row for row in rows}
    grouped = defaultdict(list)
    for row in rows:
        identifier = row['メッセージID']
        if re.fullmatch(r'Message_\d+_\d+_\d+_\d+', identifier):
            grouped[identifier.rsplit('_', 1)[0]].append(row)
    hits = [row['メッセージID'] for row in rows
            if KEYWORDS.search(row['日本語'] + row['簡体'])]
    discovered = {identifier.rstrip('_').rsplit('_', 1)[0] for identifier in hits
                  if identifier.startswith('Message_')}
    document = TOPIC.read_text(encoding='utf-8')
    review = json.loads(MANIFEST.read_text(encoding='utf-8'))
    cited = sorted(set(re.findall(r'`(Message_\d+_\d+_\d+_\d+)`', document)))
    selected = discovered | {identifier.rsplit('_', 1)[0] for identifier in cited}
    selected |= set(review['completeZhHansGroups']) | set(review['ranges'])
    transcripts, indexed = {}, {}
    for group in sorted(selected):
        scene = []
        for row in grouped[group]:
            identifier = row['メッセージID']
            extra = by_id.get(identifier + '_', {})
            ids = [identifier]
            if any(extra.get(column, '').strip() for column in [*LANG_COLUMNS.values(), '韓国語']):
                ids.append(identifier + '_')
            item = {'id': identifier, 'group': group, 'actor': row['キャラ'],
                    'speakerType': classify_actor(row['キャラ']), 'sourceIds': ids,
                    'reviewedZhHans': group in review['completeZhHansGroups'] or any(
                        lo <= int(identifier.rsplit('_', 1)[1]) <= hi
                        for lo, hi in review['ranges'].get(group, []))}
            for key, column in LANG_COLUMNS.items():
                item[key] = row[column] + ('\n' + extra[column] if extra.get(column, '').strip() else '')
            scene.append(item)
            indexed[identifier] = item
        transcripts[group] = scene
    for identifier in cited:
        if identifier not in indexed or not indexed[identifier]['reviewedZhHans']:
            raise ValueError(f'Citation outside reviewed scope: {identifier}')
    profile = json.loads((ROOT / 'assets/character-profile.json').read_text(encoding='utf-8'))
    facts = [fact for fact in profile['canonFacts'] if fact.get('researchTopic') == 'beastheart-thoughtline']
    for fact in facts:
        for identifier in fact['sourceIds']:
            if identifier not in cited:
                raise ValueError(f'Runtime fact not cited by topic: {fact["id"]}: {identifier}')
    data = {'version': 1, 'topic': 'beastheart-thoughtline', 'runtimeIntegrated': True,
            'readerAssumption': 'completed-game; exclusive outcomes and character memory remain distinct',
            'source': 'local ExampleSource_win/data/Message.csv',
            'sourceSha256': hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
            'document': str(TOPIC.relative_to(ROOT)).replace('\\', '/'),
            'documentSha256': hashlib.sha256(TOPIC.read_bytes()).hexdigest(),
            'reviewManifestSha256': hashlib.sha256(MANIFEST.read_bytes()).hexdigest(),
            'selection': {'rawKeywordHitCount': len(hits), 'rawKeywordHitIds': hits,
                          'keywordGroups': sorted(discovered),
                          'contextOnlyGroups': sorted(selected - discovered)},
            'review': review, 'runtimeFactIds': [fact['id'] for fact in facts],
            'citedIds': cited, 'citations': [indexed[identifier] for identifier in cited],
            'sceneTranscripts': transcripts}
    OUTPUT.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Worldview evidence: {len(hits)} raw hits, {len(discovered)} keyword groups, '
          f'{len(cited)} citations, {len(facts)} runtime summaries. No network/model calls.')
    return data


if __name__ == '__main__':
    build()
