import { randomUUID } from 'node:crypto';
import { Recovery as CoreRecovery, type RecoveryOptions } from '../shared/core/appearance-recovery';

export class Recovery extends CoreRecovery {
  constructor(options: RecoveryOptions) {
    super(options, randomUUID);
  }
}
