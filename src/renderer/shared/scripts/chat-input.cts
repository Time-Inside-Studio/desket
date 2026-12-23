export type ChatPayload = string | { dialogue: string; action: string };
export type ChatSnapshot = { dialogue: string; action: string; payload: ChatPayload };
export type ChatInputCore = {
  limit: number;
  memoryIntent: (text: string) => { action: string; text: string } | undefined;
  instruction: string;
  normalize: (value: unknown) => { text: string; dialogue: string; action: string; structured: boolean };
};
export type ChatInput = ChatInputCore & {
  capture: (form: HTMLFormElement) => ChatSnapshot;
  clear: (form: HTMLFormElement, snapshot: ChatSnapshot) => void;
  wire: (form: HTMLFormElement, onInput?: () => void) => void;
};

(function (root: typeof globalThis, factory: (core: ChatInputCore) => ChatInput) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./chat-input-core.js'));
  else Reflect.set(root, 'DesketChatInput', factory(Reflect.get(root, 'DesketChatInputCore')));
})(globalThis, function (core) {
  function capture(form: HTMLFormElement): ChatSnapshot {
    const dialogue = form.querySelector<HTMLTextAreaElement>('#message')!.value;
    const action = form.querySelector<HTMLTextAreaElement>('#action')!.value;
    const payload = action.trim() ? { dialogue, action } : dialogue;
    return { dialogue, action, payload };
  }
  function clear(form: HTMLFormElement, snapshot: ChatSnapshot) {
    for (const key of ['dialogue', 'action'] as const) {
      const input = form.querySelector<HTMLTextAreaElement>(key === 'dialogue' ? '#message' : '#action')!;
      if (input.value === snapshot[key]) input.value = '';
    }
  }
  function wire(form: HTMLFormElement, onInput: () => void = () => {}) {
    for (const input of form.querySelectorAll('textarea')) {
      let composing = false, settling = false;
      input.addEventListener('compositionstart', () => { composing = true; });
      input.addEventListener('compositionend', () => {
        composing = false;
        settling = true;
        setTimeout(() => { settling = false; }, 0);
      });
      input.addEventListener('input', onInput);
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !composing && !settling && event.keyCode !== 229) {
          event.preventDefault();
          form.requestSubmit();
        }
      });
    }
  }
  return { ...core, capture, clear, wire };
});
