import { providers } from '@pet/sdk';

export function start() {
  providers.register('example.transform.upper', args => ({ text: String(args.text || '').toUpperCase() }));
}
