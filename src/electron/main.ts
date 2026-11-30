import { app, dialog } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const args = process.argv;

if (args.includes('--smoke-test') && args.includes('--generic-software-rendering')) {
  app.disableHardwareAcceleration();
}

if (args.includes('--update-health')) {
  require(path.join(root, 'dist/runtime/platform/engine-health.cjs'))
    .run({ app, root })
    .catch((error: { code?: string }) => {
      console.error(
        'Candidate health verification failed: ' +
          (/^update-[a-z-]+$/.test(error.code || '') ? error.code : 'update-health-failed'),
      );
      app.exit(1);
    });
} else if (args.includes('--engine-update-supervisor')) {
  require(path.join(root, 'dist/runtime/platform/engine-supervisor.cjs'))
    .run({ app, root })
    .catch((error: { code?: string; message?: string }) => {
      console.error('Engine supervisor stopped: ' + (error.code || error.message || 'initialization-failed'));
      app.exit(1);
    });
} else if (args.some((arg) => arg === '--offline-update-tool' || arg.startsWith('--offline-update-tool='))) {
  require(path.join(root, 'dist/runtime/platform/update-tool.cjs'))
    .run({ app, root })
    .catch(() => {
      console.error('Offline update tool failed before a complete receipt was written.');
      app.exit(1);
    });
} else if (args.includes('--scenario-travel')) {
  const entry = path.join(root, 'mvp/scenario-layout-capacity-20261123/main.cjs');
  if (fs.existsSync(entry)) require(entry);
  else {
    void app.whenReady().then(() => {
      dialog.showErrorBox('情景聊天不可用', '此安装包未包含情景换场组件。');
      app.exit(1);
    });
  }
} else {
  require(path.join(root, 'dist/runtime/main.cjs')).startApplication();
}
