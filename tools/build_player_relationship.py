"""Inventory all ExampleCharacter scenes without treating export as semantic review.

Only explicitly selected, non-graphic citations are copied to the new evidence
file. The full source stays in the original local game directory.
"""
import csv
import hashlib
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT.parent / 'ExampleSource/ExampleSource_win/data/Message.csv'
BASE = ROOT / 'assets/canon-topics'
DOCUMENT = ROOT / 'docs/canon-topics/04-示例角色与主角的关系发展.md'
LANGS = {'ja': '日本語', 'zhHans': '簡体', 'zhHant': '繁体', 'en': '英語'}


def digest(value):
    return hashlib.sha256(value).hexdigest()


def encode(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')


def build():
    with SOURCE.open(encoding='utf-8-sig', newline='') as stream:
        raw = list(csv.DictReader(stream))
    by_id = {row['メッセージID']: row for row in raw}
    grouped = defaultdict(list)
    for row in raw:
        identifier = row['メッセージID']
        if re.fullmatch(r'Message_\d+_\d+_\d+_\d+', identifier):
            grouped[identifier.rsplit('_', 1)[0]].append(row)
    notes = json.loads((BASE / 'player-relationship-review.json').read_text(encoding='utf-8'))
    reviewed = {row['group']: row for row in notes['groups']}
    assert len(reviewed) == len(notes['groups']), 'duplicate group review'
    inventory = []
    for group, rows in grouped.items():
        if not any(row['キャラ'] == 'ブンジ' for row in rows):
            continue
        expanded = [entry for row in rows for entry in (row, by_id.get(row['メッセージID'] + '_')) if entry]
        note = reviewed.get(group)
        ids = {row['メッセージID'] for row in rows}
        if note:
            assert set(note['sourceIds']) <= ids, group
            assert set(note.get('japaneseCheckedIds', [])) <= ids, group
            assert note['readStatus'] == 'zhHans-full-group'
            assert note['groupSha256'] == digest(encode(expanded)), f'stale review: {group}'
        inventory.append({
            'group': group, 'jointWithProtagonist': any(row['キャラ'] == '主人公' for row in rows),
            'mainRows': len(rows), 'continuationRows': len(expanded) - len(rows),
            'speakers': dict(Counter(row['キャラ'] or '(unspecified)' for row in rows)),
            'groupSha256': digest(encode(expanded)),
            'readStatus': note['readStatus'] if note else 'pending',
            'review': note,
        })
    assert set(reviewed) <= {row['group'] for row in inventory}
    inventory.sort(key=lambda row: tuple(int(part) for part in row['group'].split('_')[1:]))
    total = len(inventory)
    done = sum(row['readStatus'] != 'pending' for row in inventory)
    coverage = {
        'version': 1, 'source': 'local data/Message.csv', 'sourceSha256': digest(SOURCE.read_bytes()),
        'scope': 'all groups containing the exact ExampleCharacter speaker, joint and indirect scenes kept separate',
        'complete': done == total, 'totalGroups': total,
        'jointGroups': sum(row['jointWithProtagonist'] for row in inventory),
        'jointMainRows': sum(row['mainRows'] for row in inventory if row['jointWithProtagonist']),
        'reviewedGroups': done, 'pendingGroups': total - done,
        'eventConditionsReconstructed': False, 'routeMerge': False,
        'note': 'Inventory, hashes and tests are not semantic review. Pending groups have no inferred conclusions.',
        'groups': inventory,
    }
    coverage_file = BASE / 'player-relationship-coverage.json'
    coverage_file.write_text(json.dumps(coverage, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    cited = sorted(set(re.findall(r'`(Message_\d+_\d+_\d+_\d+)`', DOCUMENT.read_text(encoding='utf-8'))))
    citations = []
    for identifier in cited:
        group = identifier.rsplit('_', 1)[0]
        assert group in reviewed, f'unreviewed citation: {identifier}'
        assert identifier in notes['nonGraphicCitationIds'], f'not selected for non-graphic export: {identifier}'
        row, extra = by_id[identifier], by_id.get(identifier + '_', {})
        citations.append({
            'id': identifier, 'group': group, 'actor': row['キャラ'],
            'sourceIds': [identifier] + ([identifier + '_'] if any(extra.get(lang, '').strip() for lang in LANGS.values()) else []),
            **{key: row[column] + ('\n' + extra[column] if extra.get(column, '').strip() else '') for key, column in LANGS.items()},
        })
    evidence = {
        'version': 1, 'document': DOCUMENT.relative_to(ROOT).as_posix(),
        'documentSha256': digest(DOCUMENT.read_bytes()), 'sourceSha256': coverage['sourceSha256'],
        'coverageFile': coverage_file.relative_to(ROOT).as_posix(),
        'coverageSha256': digest(coverage_file.read_bytes()), 'reviewManifestSha256': digest((BASE / 'player-relationship-review.json').read_bytes()),
        'completeSemanticReview': coverage['complete'], 'runtimeIntegrated': True,
        'reviewedGroups': done, 'totalGroups': total,
        'citedIds': cited, 'citations': citations,
        'note': 'Only selected non-graphic source lines. Full transcripts remain in the original local CSV. Branches and uncertain labels are not merged.',
    }
    (BASE / 'player-relationship-evidence.json').write_text(json.dumps(evidence, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Inventoried {total} groups; explicitly reviewed {done}; pending {total - done}. No model/network calls.')


if __name__ == '__main__':
    build()
