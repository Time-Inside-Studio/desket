import { useRef, useState } from 'react';
import { notify } from '../notifications';
import { chat } from './chat-api';
import type { ChatAction } from './types';

export function useGroupChatActions() {
  const [pending, setPending] = useState('');
  const requestBusy = useRef('');
  const act: ChatAction = async (name, input = {}) => {
    if (requestBusy.current && name !== 'cancel-summary' && name !== 'stop') return false;
    const interrupt = !!requestBusy.current;
    if (!interrupt) {
      requestBusy.current = name;
      setPending(name);
    }
    try {
      const result = await chat(name, input);
      if (result?.receiptWarning) notify(result.receiptWarning);
      return true;
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), true);
      return false;
    } finally {
      if (!interrupt) {
        requestBusy.current = '';
        setPending('');
      }
    }
  };
  return { act, pending };
}
