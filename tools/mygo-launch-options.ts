import { isAbsolute, join } from 'node:path';

export function parseLaunchOptions(input: string[], root: string) {
  const args = [...input];
  const frontendDev = args[0] === '--frontend-dev';
  if (frontendDev) args.shift();
  const profileOption = args.findIndex((arg) => arg === '--profile-root' || arg.startsWith('--profile-root='));
  let profile = join(root, 'output', 'platform-dev-data-mygo-v5');
  if (profileOption !== -1) {
    const option = args[profileOption];
    const value = option === '--profile-root' ? args[profileOption + 1] : option.slice('--profile-root='.length);
    if (!value || !isAbsolute(value)) throw new Error('请为 --profile-root 提供绝对目录。');
    profile = value;
    args.splice(profileOption, option === '--profile-root' ? 2 : 1);
    if (args.some((arg) => arg === '--profile-root' || arg.startsWith('--profile-root='))) {
      throw new Error('资料目录参数重复。');
    }
  }
  return { frontendDev, profile, args };
}
