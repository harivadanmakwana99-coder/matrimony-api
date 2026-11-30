import { ERROR_CODES, type ReportReason } from '@/shared';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/crypto';
import type { AuditLogger } from '@/modules/audit/audit.service';
import type { RequestContext } from '@/modules/auth/auth.service';
import type { ReportRepository } from '@/modules/misc/misc.types';
import type { UserRepository } from '@/modules/users/user.repository';

export class ReportService {
  constructor(
    private readonly d: { reports: ReportRepository; users: UserRepository; audit: AuditLogger; now: () => Date },
  ) {}

  async create(reporterId: string, input: { reportedUserId: string; reason: ReportReason; details?: string | null }, ctx: RequestContext) {
    if (reporterId === input.reportedUserId) throw AppError.badRequest(ERROR_CODES.CANNOT_REPORT_SELF);
    const target = await this.d.users.findById(input.reportedUserId);
    if (!target || target.status === 'DELETED') throw AppError.notFound(ERROR_CODES.PROFILE_NOT_FOUND);
    if (await this.d.reports.findOpen(reporterId, input.reportedUserId)) throw AppError.conflict(ERROR_CODES.ALREADY_REPORTED);

    const id = newId();
    await this.d.reports.create({
      id,
      reporterId,
      reportedUserId: input.reportedUserId,
      reason: input.reason,
      details: input.details?.trim() || null,
      status: 'OPEN',
      reviewedBy: null,
      reviewedAt: null,
      resolutionNote: null,
      createdAt: this.d.now(),
    });
    await this.d.audit.log({ action: 'PROFILE_REPORTED', actorId: reporterId, targetUserId: input.reportedUserId, entityType: 'REPORT', entityId: id, ...ctx });
    return { id };
  }
}
