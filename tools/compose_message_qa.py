"""Compose only captured app surfaces; no desktop or other-app pixels."""
import json
from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parents[1] / 'qa'
for name in ('desktop-standing', 'desktop-sitting'):
    rows = json.loads((root / f'{name}.json').read_text(encoding='utf-8'))
    left = min(r['bounds']['x'] for r in rows) - 20
    top = min(r['bounds']['y'] for r in rows) - 20
    right = max(r['bounds']['x'] + r['bounds']['width'] for r in rows) + 20
    bottom = max(r['bounds']['y'] + r['bounds']['height'] for r in rows) + 20
    canvas = Image.new('RGBA', (right-left, bottom-top), '#333431')
    for r in rows:
        b = r['bounds']
        im = Image.open(root / r['file']).convert('RGBA').resize((b['width'], b['height']), Image.Resampling.LANCZOS)
        canvas.alpha_composite(im, (b['x']-left, b['y']-top))
    canvas.convert('RGB').save(root / f'{name}.png')
