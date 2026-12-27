// Run on macOS with Bun and sharp (only needed when updating artwork).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';

process.chdir(import.meta.dirname);
const svg = (name, width) => sharp(name + '.svg', { density: 288 }).resize(width).png().toBuffer();
// The installer draws the official light-background wordmark at up to 5x scale.
writeFileSync('desket-wordmark-light.png', await svg('desket-wordmark-light', 542));
const paw = '../../assets/icon.png';
const tile = await svg('tile', 1024);
const shadow = await sharp(tile).ensureAlpha().linear([0, 0, 0, 0.2], [0, 0, 0, 0]).blur(14).png().toBuffer();
const app = await sharp({ create: { width: 1024, height: 1024, channels: 4, background: '#0000' } })
  .composite([
    { input: shadow, top: 12, left: 0 },
    { input: tile },
    { input: await sharp(paw).resize(714).png().toBuffer(), left: 155, top: 155 },
  ]).png().toBuffer();

const temp = mkdtempSync(join(tmpdir(), 'desket-'));
try {
  const folder = join(temp, 'Desket.iconset');
  mkdirSync(folder);
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const filename = 'icon_' + size + 'x' + size + (scale === 2 ? '@2x' : '') + '.png';
      await sharp(app).resize(size * scale).png().toFile(join(folder, filename));
    }
  }
  execFileSync('iconutil', ['-c', 'icns', folder, '-o', '../../assets/icon.icns']);
} finally {
  rmSync(temp, { recursive: true, force: true });
}

// ICO directory entries point to the embedded PNGs. Windows uses less outer padding.
const sizes = [16, 24, 32, 48, 64, 128, 256];
const directory = Buffer.alloc(6 + 16 * sizes.length);
directory.writeUInt16LE(1, 2);
directory.writeUInt16LE(sizes.length, 4);
let offset = directory.length;
const images = [];
for (const [i, size] of sizes.entries()) {
  const png = await sharp(app).extract({ left: 76, top: 76, width: 872, height: 872 }).resize(size).png().toBuffer();
  const entry = 6 + 16 * i;
  directory[entry] = directory[entry + 1] = size % 256;
  directory.writeUInt16LE(1, entry + 4);
  directory.writeUInt16LE(32, entry + 6);
  directory.writeUInt32LE(png.length, entry + 8);
  directory.writeUInt32LE(offset, entry + 12);
  images.push(png);
  offset += png.length;
}
writeFileSync('../../assets/icon.ico', Buffer.concat([directory, ...images]));

// Runtime ICO uses the monochrome lineart mark directly without the app tile.
const runtimeImages = [];
const runtimeDirectory = Buffer.alloc(6 + 16 * sizes.length);
runtimeDirectory.writeUInt16LE(1, 2);
runtimeDirectory.writeUInt16LE(sizes.length, 4);
let runtimeOffset = runtimeDirectory.length;
for (const [i, size] of sizes.entries()) {
  const png = await sharp('../../assets/runtime.png').resize(size, size).png().toBuffer();
  const entry = 6 + 16 * i;
  runtimeDirectory[entry] = runtimeDirectory[entry + 1] = size % 256;
  runtimeDirectory.writeUInt16LE(1, entry + 4);
  runtimeDirectory.writeUInt16LE(32, entry + 6);
  runtimeDirectory.writeUInt32LE(png.length, entry + 8);
  runtimeDirectory.writeUInt32LE(runtimeOffset, entry + 12);
  runtimeImages.push(png);
  runtimeOffset += png.length;
}
writeFileSync('../../assets/runtime.ico', Buffer.concat([runtimeDirectory, ...runtimeImages]));
writeFileSync('../../internal/desktop/menubar.png', await svg('menubar', 36));

// A single 2x panorama. The setup pane uses its middle 232 points verbatim.
const scene = await sharp(await svg('landscape', 1360))
  .composite([{ input: await svg('studio-standard-light', 240), left: 560, top: 210 }]).png().toBuffer();
await sharp(scene).extract({ left: 448, top: 0, width: 464, height: 308 }).png().toFile('setup.png');
await sharp({ create: { width: 1360, height: 840, channels: 3, background: 'white' } })
  .composite([{ input: scene, gravity: 'south' }, { input: await svg('arrow', 224), left: 568, top: 292 }])
  .png().toFile('dmg@2x.png');
await sharp('dmg@2x.png').resize(680).png().toFile('dmg.png');
