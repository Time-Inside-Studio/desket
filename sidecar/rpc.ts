import { createInterface } from 'node:readline';

type Packet = {
  id?: number;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: string;
};

type Pending = { resolve: (value: any) => void; reject: (error: Error) => void; timer: Timer };

export function createRPC(receive: (method: string, params: any) => unknown, onDisconnect: () => void) {
  const pending = new Map<number, Pending>();
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const output = process.stdout.write.bind(process.stdout);
  let nextId = 0;

  function sendPacket(packet: Packet) {
    output(JSON.stringify(packet) + '\n');
  }

  function send(method: string, params: unknown) {
    sendPacket({ method, params });
  }

  function call<T = any>(method: string, params: unknown): Promise<T> {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Host request timed out: ${method}`));
      }, /^(?:dialog|credential|menu)\./.test(method) ? 10 * 60_000 : 30_000);
      pending.set(id, { resolve, reject, timer });
      try {
        sendPacket({ id, method, params });
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        reject(error);
      }
    });
  }

  input.on('line', async (line) => {
    let packet: Packet;
    try {
      packet = JSON.parse(line);
    } catch (error) {
      console.error('Invalid Desket host message:', error);
      return;
    }
    if (packet.method) {
      try {
        const result = await receive(packet.method, packet.params);
        if (packet.id) sendPacket({ id: packet.id, result: result ?? null });
      } catch (error) {
        if (packet.id) {
          sendPacket({ id: packet.id, error: error instanceof Error ? error.message : String(error) });
        } else {
          console.error('Desket host notification failed:', error);
        }
      }
    } else if (packet.id) {
      const task = pending.get(packet.id);
      if (!task) return;
      pending.delete(packet.id);
      clearTimeout(task.timer);
      if (packet.error) task.reject(new Error(packet.error));
      else task.resolve(packet.result);
    }
  });
  input.on('close', () => {
    for (const task of pending.values()) {
      clearTimeout(task.timer);
      task.reject(new Error('Desket host disconnected'));
    }
    pending.clear();
    onDisconnect();
  });

  return { send, call };
}
