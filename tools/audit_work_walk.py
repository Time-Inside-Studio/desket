"""Read-only source audit of the twelve work walk candidates; no network calls."""
from pathlib import Path
import hashlib
import json

from PIL import Image, ImageChops, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
BATCH = ROOT / 'output/imagegen/full-clothed-v1'
DEST = ROOT / 'qa/work-walk-review-20261028'
SIZE = (502, 760)
THRESHOLD = 127


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def mask(image):
    return image.getchannel('A').point(lambda value: 255 if value > THRESHOLD else 0)


def scanline(binary, y, left=0, right=502):
    bounds = binary.crop((left, y, right, y + 1)).getbbox()
    return bounds[2] - bounds[0] if bounds else None


def measure(image):
    binary = mask(image)
    bounds = binary.getbbox()
    return {
        'alphaBoundsExclusive': list(bounds) if bounds else None,
        'lowestOpaquePixelY': bounds[3] - 1 if bounds else None,
        'topEdgePixels': binary.crop((0, 0, 502, 1)).histogram()[255],
        'bottomEdgePixels': binary.crop((0, 759, 502, 760)).histogram()[255],
        'fixedScanline70WidthIn125To350': scanline(binary, 70, 125, 350),
        'fixedScanline190Width': scanline(binary, 190),
    }


def change(left, right):
    left, right = mask(left), mask(right)
    changed = ImageChops.difference(left, right).histogram()[255]
    union = ImageChops.lighter(left, right).histogram()[255]
    return {'changedSilhouettePixels': changed,
            'changedFractionOfUnion': round(changed / union, 6) if union else 0}


def backdrop():
    result = Image.new('RGBA', SIZE, '#ececeb')
    drawing = ImageDraw.Draw(result)
    for y in range(0, 760, 32):
        for x in range(0, 502, 32):
            if (x // 32 + y // 32) % 2:
                drawing.rectangle((x, y, x + 31, y + 31), fill='#d9dedd')
    return result


def board(items, overlay=False):
    result = Image.new('RGB', (1004, ((len(items) + 3) // 4) * 420), '#f5f2ea')
    drawing = ImageDraw.Draw(result)
    for index, (label, image, measurements) in enumerate(items):
        x, y = (index % 4) * 251, (index // 4) * 420
        tile = backdrop()
        tile.alpha_composite(image)
        guide = ImageDraw.Draw(tile)
        guide.line((0, 754, 501, 754), fill='#d45522', width=2)
        guide.line((251, 0, 251, 759), fill='#578183', width=1)
        result.paste(tile.convert('RGB').resize((251, 380), Image.Resampling.LANCZOS), (x, y + 22))
        drawing.rectangle((x, y, x + 250, y + 21), fill='#263d41')
        drawing.text((x + 6, y + 5), label, fill='white')
        caption = ('cyan=ref / pink=frame' if overlay else
                   f"top={measurements['alphaBoundsExclusive'][1]} low={measurements['lowestOpaquePixelY']}")
        drawing.text((x + 6, y + 404), caption, fill='#263d41')
    return result


def silhouette_overlay(reference, candidate):
    ref_mask, candidate_mask = mask(reference), mask(candidate)
    result = Image.new('RGBA', SIZE)
    result.paste('#2bb5c4', (0, 0, *SIZE), ref_mask)
    result.paste('#dc4b8c', (0, 0, *SIZE), candidate_mask)
    result.paste('#34494d', (0, 0, *SIZE), ImageChops.darker(ref_mask, candidate_mask))
    return result


def main():
    plan = json.loads((BATCH / 'jobs.json').read_text(encoding='utf-8-sig'))
    jobs = sorted((job for job in plan['jobs'] if job['outfit'] == 'work' and job['action'] == 'walk'),
                  key=lambda job: job['index'])
    if [job['index'] for job in jobs] != list(range(12)):
        raise ValueError('Expected exactly work walk frames 00 through 11')
    reference_path = BATCH / 'references/work-standing-502.png'
    inputs = [reference_path, BATCH / 'jobs.json', BATCH / 'progress.json',
              BATCH / 'manifest.json', BATCH / 'delivery-check.json']
    inputs += [BATCH / job['frame'] for job in jobs]
    inputs += [ROOT / job['result'] for job in jobs]
    before = {str(path.relative_to(ROOT)): sha256(path) for path in inputs}
    with Image.open(reference_path) as source:
        reference = source.convert('RGBA')
    if reference.size != SIZE:
        raise ValueError('Unexpected reference size')
    images, rows = [], []
    for job in jobs:
        with Image.open(BATCH / job['frame']) as source:
            source.load()
            if source.size != SIZE or source.mode != 'RGBA':
                raise ValueError(f"Unexpected format: {job['id']}")
            image = source.copy()
        origin = json.loads((ROOT / job['result']).read_text(encoding='utf-8-sig'))
        rows.append({'id': job['id'], 'frame': job['frame'], 'plannedPose': job['poseDescription'],
                     'sourceSheet': origin.get('sourceSheet'), 'nativeCellSize': origin.get('nativeCellSize'),
                     'metrics': measure(image)})
        images.append(image)
    transitions = [dict(fromFrame=rows[index]['id'], toFrame=rows[(index + 1) % 12]['id'],
                        **change(images[index], images[(index + 1) % 12])) for index in range(12)]
    reference_metrics = measure(reference)
    normal = [('Original reference', reference, reference_metrics)]
    normal += [(row['id'], image, row['metrics']) for row, image in zip(rows, images)]
    overlays = [(row['id'], silhouette_overlay(reference, image), row['metrics'])
                for row, image in zip(rows, images)]
    DEST.mkdir(parents=True, exist_ok=True)
    board(normal).save(DEST / 'reference-and-frames.png')
    board(overlays, overlay=True).save(DEST / 'silhouette-overlays.png')
    after = {str(path.relative_to(ROOT)): sha256(path) for path in inputs}
    if before != after:
        raise RuntimeError('Inputs changed during audit; discard this audit and investigate')
    report = {'schemaVersion': 1, 'scope': 'work-walk-00..11 only', 'canvas': list(SIZE),
              'alphaThresholdExclusive': THRESHOLD, 'groundGuideY': 754,
              'limits': ['Alpha extents and fixed scanlines are not anatomical landmarks.',
                         'Lowest opaque pixel is not an identified support-foot contact.',
                         'Silhouette differences include legitimate pose changes, not only defects.',
                         'Static inspection does not measure runtime foot sliding or physical DPI.'],
              'reference': reference_metrics, 'frames': rows, 'transitionsIncludingWrap': transitions,
              'inputSha256': before, 'inputsUnchanged': True, 'networkUsed': False,
              'qualityApproved': False, 'runtimeInstalled': False}
    (DEST / 'measurements.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'framesInspected': len(rows), 'inputsUnchanged': True,
                      'output': str(DEST), 'qualityApproved': False}))


if __name__ == '__main__':
    main()
