import type { Logger } from '@/lib/logger';
import type { AuditEntry, AuditRepository } from './audit.repository';

/** Best-effort audit trail: failures are logged, never surfaced to the user. */
export class AuditLogger {
  constructor(
    private readonly repo: AuditRepository,
    private readonly logger: Logger,
  ) {}

  async log(entry: AuditEntry): Promise<void> {
    try {
      await this.repo.record(entry);
    } catch (err) {
      this.logger.error({ err, action: entry.action }, 'Failed to write audit log');
    }
  }
}
