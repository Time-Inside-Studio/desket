export type ModelLogLevel = 'off' | 'basic' | 'detailed';
export type ModelPrice = { model: string; input: number; output: number; currency: string };
export type ModelLogRequest =
  ['view' | 'clear'] | ['price', ModelPrice] | ['level', ModelLogLevel] | ['copy', string[]];

export function isModelLogRequest(command: unknown, input: unknown): boolean {
  if (command === 'view' || command === 'clear') return input == null;
  if (command === 'level') return input === 'off' || input === 'basic' || input === 'detailed';
  if (command === 'copy')
    return (
      Array.isArray(input) &&
      input.length <= 120 &&
      input.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 256 && !id.includes('\0'))
    );
  if (command !== 'price' || !input || typeof input !== 'object' || Array.isArray(input)) return false;
  const price = input as Record<string, unknown>;
  return (
    typeof price.model === 'string' &&
    !!price.model.trim() &&
    price.model.length <= 500 &&
    typeof price.input === 'number' &&
    Number.isFinite(price.input) &&
    price.input >= 0 &&
    typeof price.output === 'number' &&
    Number.isFinite(price.output) &&
    price.output >= 0 &&
    typeof price.currency === 'string' &&
    !!price.currency.trim() &&
    price.currency.length <= 12
  );
}
