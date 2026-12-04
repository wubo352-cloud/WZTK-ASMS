import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';

import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { IssueAttachmentSummary, UserSummary } from '@wztk/contracts';

import { DatabaseService } from '../../infrastructure/database/database.service';
import { ProjectDataScopeService } from '../authorization/project-data-scope.service';
import { issueRecordFilter } from '../issues/issue-record-scope';

export const ISSUE_IMAGE_MAX_BYTES = 4 * 1024 * 1024;

export interface ImageUpload {
  readonly originalname: string;
  readonly buffer: Buffer;
}

const imageMetadata = {
  id: true,
  original_file_name: true,
  mime_type: true,
  file_size_bytes: true,
  created_at: true,
  uploader: { select: { display_name: true } },
} as const satisfies Prisma.AttachmentSelect;

const extensions: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

@Injectable()
export class IssueAttachmentsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly projectScope: ProjectDataScopeService,
  ) {}

  async list(user: UserSummary, projectId: string, issueId: string) {
    const issue = await this.readableIssue(user, projectId, issueId);
    const attachments = await this.database.attachment.findMany({
      where: { ...this.imageFilter(projectId, issueId), issue },
      select: imageMetadata,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    });
    return attachments.map(toSummary);
  }

  async upload(
    user: UserSummary,
    projectId: string,
    issueId: string,
    file?: ImageUpload,
  ) {
    await this.projectScope.assertProjectBusinessWrite(user, projectId);
    if (
      !file ||
      !Buffer.isBuffer(file.buffer) ||
      file.buffer.length > ISSUE_IMAGE_MAX_BYTES
    ) {
      badImage('请选择一张 4 MB 以内的现场照片或报警截图。');
    }
    const type = imageType(file.buffer);
    if (!type) badImage('仅支持有效的 JPEG、PNG 和 WebP 图片。');
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const storageKey = `issues/${issueId}/${sha256}`;
    const where = {
      ...this.imageFilter(projectId, issueId),
      storage_key: storageKey,
    };
    const purpose = user.role_code === 'PROJECT_MANAGER' ? 'MANAGE' : 'READ';
    try {
      return await this.database.$transaction(async (transaction) => {
        await this.assertIssue(transaction, user, projectId, issueId, purpose);
        const existing = await transaction.attachment.findFirst({
          where,
          select: imageMetadata,
        });
        if (existing) return toSummary(existing);
        const saved = await transaction.attachment.create({
          data: {
            project_id: projectId,
            issue_id: issueId,
            uploader_id: user.id,
            attachment_type: 'PHOTO',
            storage_key: storageKey,
            original_file_name: imageName(file.originalname, type),
            mime_type: type,
            file_size_bytes: BigInt(file.buffer.length),
            sha256,
            created_by: user.id,
            updated_by: user.id,
            content: { create: { bytes: new Uint8Array(file.buffer) } },
          },
          select: imageMetadata,
        });
        return toSummary(saved);
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        // A simultaneous retry can commit the same image before this request.
        await this.assertIssue(
          this.database,
          user,
          projectId,
          issueId,
          purpose,
        );
        const existing = await this.database.attachment.findFirst({
          where,
          select: imageMetadata,
        });
        if (existing) return toSummary(existing);
      }
      throw error;
    }
  }

  async download(
    user: UserSummary,
    projectId: string,
    issueId: string,
    attachmentId: string,
  ) {
    const issue = await this.readableIssue(user, projectId, issueId);
    const image = await this.database.attachment.findFirst({
      where: {
        ...this.imageFilter(projectId, issueId),
        id: attachmentId,
        issue,
      },
      select: { mime_type: true, content: { select: { bytes: true } } },
    });
    if (!image?.content || !Object.hasOwn(extensions, image.mime_type)) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: '找不到该问题的附件。',
      });
    }
    return { mimeType: image.mime_type, bytes: image.content.bytes };
  }

  private imageFilter(
    projectId: string,
    issueId: string,
  ): Prisma.AttachmentWhereInput {
    return {
      project_id: projectId,
      issue_id: issueId,
      daily_report_id: null,
      attachment_type: 'PHOTO',
      deleted_at: null,
      content: { isNot: null },
    };
  }

  private async readableIssue(
    user: UserSummary,
    projectId: string,
    issueId: string,
  ) {
    const where = issueRecordFilter(
      user,
      this.projectScope.buildProjectFilter(user, 'READ'),
      projectId,
      issueId,
    );
    const issue = await this.database.issue.findFirst({
      where,
      select: { id: true },
    });
    if (!issue) {
      await this.projectScope.assertProjectAccess(user, projectId, 'READ');
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: '找不到该项目的问题。',
      });
    }
    return where;
  }

  private async assertIssue(
    database: Pick<Prisma.TransactionClient, 'issue'>,
    user: UserSummary,
    projectId: string,
    issueId: string,
    purpose: 'READ' | 'MANAGE',
  ) {
    const issue = await database.issue.findFirst({
      where: {
        id: issueId,
        project_id: projectId,
        deleted_at: null,
        project: this.projectScope.buildProjectFilter(user, purpose),
      },
      select: { id: true },
    });
    if (!issue) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: '找不到该项目的问题。',
      });
    }
  }
}

function imageType(bytes: Buffer) {
  if (isPng(bytes)) return 'image/png';
  if (
    bytes.length >= 16 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff &&
    bytes[bytes.length - 2] === 0xff &&
    bytes[bytes.length - 1] === 0xd9 &&
    bytes.includes(Buffer.from([0xff, 0xda]), 3)
  )
    return 'image/jpeg';
  if (
    bytes.length >= 20 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP' &&
    bytes.readUInt32LE(4) + 8 === bytes.length &&
    hasWebPImage(bytes)
  )
    return 'image/webp';
  return undefined;
}

function isPng(bytes: Buffer) {
  if (
    bytes.length < 45 ||
    !bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
    bytes.readUInt32BE(8) !== 13 ||
    bytes.toString('ascii', 12, 16) !== 'IHDR' ||
    bytes.readUInt32BE(16) === 0 ||
    bytes.readUInt32BE(20) === 0
  ) {
    return false;
  }

  let hasImageData = false;
  for (let position = 8; position + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(position);
    const end = position + 8 + length;
    if (
      end + 4 > bytes.length ||
      crc32(bytes.subarray(position + 4, end)) !== bytes.readUInt32BE(end)
    )
      return false;

    const chunk = bytes.toString('ascii', position + 4, position + 8);
    if (chunk === 'IDAT' && length > 0) hasImageData = true;
    if (chunk === 'IEND')
      return length === 0 && hasImageData && end + 4 === bytes.length;
    position = end + 4;
  }
  return false;
}

function hasWebPImage(bytes: Buffer) {
  let hasImageData = false;
  let position = 12;
  while (position + 8 <= bytes.length) {
    const chunk = bytes.toString('ascii', position, position + 4);
    const length = bytes.readUInt32LE(position + 4);
    position += 8 + length + (length % 2);
    if (position > bytes.length) return false;
    if (
      (chunk === 'VP8 ' && length >= 10) ||
      (chunk === 'VP8L' && length >= 5) ||
      (chunk === 'ANMF' && length >= 16)
    )
      hasImageData = true;
  }
  return hasImageData && position === bytes.length;
}

function imageName(filename: string, type: string) {
  const leaf = filename.split(/[\\/]/).at(-1) ?? '';
  const stem = Array.from(
    leaf
      .normalize()
      .split('')
      .filter((character) => {
        const code = character.charCodeAt(0);
        return code > 31 && code !== 127;
      })
      .join('')
      .replace(/\.[^.]+$/, '')
      .trim(),
  )
    .slice(0, 100)
    .join('');
  return `${stem || '现场照片'}.${extensions[type]}`;
}

function badImage(message: string): never {
  throw new BadRequestException({ code: 'BAD_REQUEST', message });
}

function toSummary(
  attachment: Prisma.AttachmentGetPayload<{ select: typeof imageMetadata }>,
): IssueAttachmentSummary {
  return {
    id: attachment.id,
    filename: attachment.original_file_name,
    mime_type: attachment.mime_type,
    file_size_bytes: Number(attachment.file_size_bytes),
    uploader_name: attachment.uploader.display_name,
    created_at: attachment.created_at.toISOString(),
  };
}
