import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const packageMetadata = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
  name: string;
  productName: string;
  version: string;
};
const releaseMetadata = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/release.json'), 'utf8')) as {
  build: string;
  date: string;
};

const DISPLAY_NAME = packageMetadata.productName;
const PACKAGE_NAME = packageMetadata.name;
const VERSION = packageMetadata.version;
const BUILD = releaseMetadata.build;
const RELEASE_DATE = releaseMetadata.date;

function metadata() {
  return { name: DISPLAY_NAME, version: VERSION, build: BUILD, date: RELEASE_DATE };
}

export { ROOT, DISPLAY_NAME, PACKAGE_NAME, VERSION, BUILD, RELEASE_DATE, metadata };
