import i18n from 'i18next';
import { packageCommand } from '../api';

export async function consumePreview(
  command: string,
  input: Record<string, unknown>,
  clear: () => void,
  retry = i18n.t(($) => $['package-maintenance-retry-hint']),
) {
  try {
    return await packageCommand(command, input);
  } catch (error) {
    throw Error((error instanceof Error ? error.message : String(error)) + ' ' + retry);
  } finally {
    clear();
  }
}
