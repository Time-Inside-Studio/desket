import { registerFlatResources } from '../../i18n.ts';
import zhCN from './zh-CN.ts';
import zhHK from './zh-HK.ts';
import zhTW from './zh-TW.ts';
import en from './en.ts';

export const packageSecurityResources = { 'zh-CN': zhCN, 'zh-HK': zhHK, 'zh-TW': zhTW, en } as const;
export function registerPackageSecurityResources() {
  registerFlatResources('package-security', packageSecurityResources);
}
