import i18n from 'i18next';

export function withIncident(message: string, incidentId?: string) {
  if (!incidentId) return message;
  const label = i18n.language.startsWith('zh')
    ? /^zh-(HK|TW)/i.test(i18n.language)
      ? '問題編號'
      : '问题编号'
    : 'Incident';
  return `${message} · ${label}: ${incidentId}`;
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
