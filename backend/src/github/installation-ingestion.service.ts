import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { GithubInstallation } from './entities/github-installation.entity';
import { isUniqueViolation } from './utils/unique-violation';

@Injectable()
export class InstallationIngestionService {
  constructor(
    @InjectRepository(GithubInstallation)
    private readonly installationsRepository: Repository<GithubInstallation>,
  ) {}

  async ingest(payload: Record<string, unknown>): Promise<void> {
    const installation = payload.installation as
      | {
          id?: number | string;
          account?: { login?: string; type?: string; id?: number | string };
          repository_selection?: string;
          suspended_at?: string | null;
        }
      | undefined;
    if (!installation?.id) {
      return;
    }
    const action = typeof payload.action === 'string' ? payload.action : '';
    const installationId = String(installation.id);
    const existing = await this.installationsRepository.findOne({
      where: { installationId },
    });

    const account = installation.account ?? {};
    const fields = {
      installationId,
      accountLogin: account.login ?? 'unknown',
      accountType: account.type ?? 'User',
      accountId: account.id !== undefined ? String(account.id) : '0',
      repositorySelection: installation.repository_selection ?? null,
    };

    if (action === 'deleted') {
      const row =
        existing ??
        this.installationsRepository.create({
          ...fields,
          deletedAt: new Date(),
        });
      row.deletedAt = new Date();
      await this.installationsRepository.save(row);
      return;
    }

    if (action === 'suspend') {
      const row =
        existing ?? this.installationsRepository.create(fields);
      Object.assign(row, fields);
      row.suspendedAt = installation.suspended_at
        ? new Date(installation.suspended_at)
        : new Date();
      row.deletedAt = null;
      await this.installationsRepository.save(row);
      return;
    }

    const row = existing ?? this.installationsRepository.create(fields);
    Object.assign(row, fields);
    if (action === 'unsuspend') {
      row.suspendedAt = null;
    }
    row.deletedAt = null;
    try {
      await this.installationsRepository.save(row);
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
    }
  }
}
