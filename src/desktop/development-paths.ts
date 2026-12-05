import fs from 'node:fs';
import path from 'node:path';
import type { DesktopApp } from '../../sidecar/desktop-host';
import { DISPLAY_NAME } from './product';

const APP_NAME = DISPLAY_NAME;
type PathApp = Pick<DesktopApp, 'isPackaged' | 'setName' | 'setPath' | 'setAppLogsPath'>;

function configure(app: PathApp, root: string, args: string[] = process.argv): void {
  app.setName(APP_NAME);
  const options = args.filter((arg) => arg === '--profile-root' || arg.startsWith('--profile-root='));
  if (options.length > 1) throw Error('隔离资料目录参数重复，已停止启动');
  const explicit = options.length ? options[0].slice('--profile-root='.length) : null;
  if (
    explicit !== null &&
    (!explicit ||
      !path.isAbsolute(explicit) ||
      explicit.includes('\0') ||
      path.resolve(explicit) === path.parse(path.resolve(explicit)).root)
  ) {
    throw Error('隔离资料目录必须是明确的绝对目录，已停止启动');
  }
  if (app.isPackaged && explicit === null) return;

  const data = explicit === null ? path.join(root, 'output', 'platform-dev-data') : path.resolve(explicit);
  if (explicit !== null) {
    let current = data;
    while (true) {
      try {
        const stat = fs.lstatSync(current);
        if (stat.isSymbolicLink() || !stat.isDirectory()) throw Error('隔离资料路径包含链接或非目录，已停止启动');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }

  const folders = [
    ['appData', 'appdata'],
    ['temp', 'temp'],
    ['sessionData', 'session'],
    ['crashDumps', 'crashes'],
  ] as const;
  for (const [key, folder] of folders) {
    const target = path.join(data, folder);
    fs.mkdirSync(target, { recursive: true });
    app.setPath(key, target);
  }
  if (explicit !== null) {
    const logs = path.join(data, 'logs');
    fs.mkdirSync(logs, { recursive: true });
    app.setAppLogsPath?.(logs);
  }
}

export { APP_NAME, DISPLAY_NAME, configure };
