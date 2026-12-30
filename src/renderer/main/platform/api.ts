import i18n from 'i18next';
import { packageErrors, translateKnown } from '../../shared/dynamic-selectors';
import { registerPackageErrorsResources } from '../../shared/locales/package-errors';
import {
  isPackagePreviewPlan,
  isPackagePreviewRequest,
  type PackagePreviewPlan,
  type PackagePreviewRequest,
} from '../../../shared/contracts/package-preview';

registerPackageErrorsResources();

export function withIncident(message: string, incidentId?: string) {
  if (!incidentId) return message;
  const label = i18n.t(($) => $['core-incident-label']);
  return `${message} / ${label}: ${incidentId}`;
}

export async function command(name: string, input: any = {}) {
  const result = await window.platform.command(name, input);
  if (result?.error && (name !== 'view' || !Array.isArray(result.items)))
    throw Error(withIncident(result.error, result.incidentId));
  return result;
}
export async function settings(name: string, input: any = {}) {
  const result = await window.platform.settings(name, input);
  if (result?.error) throw Error(withIncident(result.error, result.incidentId));
  return result;
}

export async function packageCommand(name: string, input: any = {}) {
  const result = await window.platform.packages(name, input);
  if (result?.error) {
    const message = result.code ? translateKnown(i18n.t, packageErrors, result.code, result.error) : result.error;
    const { packageId, version } = result.details ?? {};
    const context = typeof packageId === 'string' && typeof version === 'string' ? `${packageId} ${version} / ` : '';
    throw Error(withIncident(context + message, result.incidentId));
  }
  return result;
}

export async function selectPackageFiles(): Promise<PackagePreviewRequest | { cancelled: true }> {
  const result: unknown = await packageCommand('select-import-files');
  if (result && typeof result === 'object' && 'cancelled' in result && result.cancelled === true)
    return { cancelled: true };
  if (!isPackagePreviewRequest(result)) throw Error(i18n.t(($) => $['package-ui-invalid-preview']));
  return result;
}

export async function previewPackages(input: PackagePreviewRequest): Promise<PackagePreviewPlan> {
  if (!isPackagePreviewRequest(input)) throw Error(i18n.t(($) => $['package-ui-invalid-preview']));
  const result: unknown = await packageCommand('preview', input);
  if (!isPackagePreviewPlan(result)) throw Error(i18n.t(($) => $['package-ui-invalid-preview']));
  return result;
}

export async function installPackagePreview(token: string, approval?: string): Promise<void> {
  await packageCommand('install', { token, approval });
}
export const labels: any = {
  idle: '尚未启动',
  starting: '正在启动',
  running: '运行中',
  stopping: '正在保存',
  restarting: '正在返回平台',
  failed: '启动失败',
  'save-failed': '保存失败，已暂停',
  'stop-blocked': '等待任务停止',
  'dispose-failed': '资源释放未完成',
  'restart-failed': '重新打开失败',
};
