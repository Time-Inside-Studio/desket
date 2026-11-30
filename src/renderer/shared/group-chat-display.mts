import { groupChatReasons, status, translateKnown, type AppTranslate } from './dynamic-selectors.ts';

const reasons: Record<string, string> = {
  角色配置需要重新同步: 'sync',
  正在私聊或其他活动: 'privateBusy',
  正在桌面共同互动: 'desktopBusy',
  尚未登记桌面能力: 'notRegistered',
  桌宠已隐藏: 'hidden',
  互动已关闭或处于专注模式: 'interactionDisabled',
  正在睡眠: 'sleeping',
  正在拖动: 'dragging',
  位置已锁定: 'positionLocked',
  正在忙碌: 'busy',
  正在其他共同互动: 'otherInteraction',
  用户停止: 'userStopped',
  用户开始操作: 'userActive',
  系统锁屏或挂起: 'systemSuspended',
  平台退出: 'platformExit',
  已离开文字聊天: 'leftChat',
  自动闲聊已关闭或参与角色被排除: 'autoDisabled',
  本地表情: 'localExpression',
};

export function localizedGroupChatReason(source: string | undefined, t: AppTranslate) {
  if (!source) return '';
  if (Object.hasOwn(reasons, source)) return translateKnown(t, groupChatReasons, reasons[source], source);
  if (source.startsWith('角色正在')) {
    const phase = source.slice('角色正在'.length);
    if (['starting', 'running', 'stopping', 'failed', 'save-failed', 'stop-blocked', 'dispose-failed'].includes(phase))
      return t(($) => $['group-chat-reason-phase'], { phase: translateKnown(t, status, phase, phase) });
  }
  return source;
}
