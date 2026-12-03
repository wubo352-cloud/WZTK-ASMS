import {
  Controller,
  Get,
  Header,
  Param,
  Post,
  Req,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type {
  IssueAttachmentListResponse,
  IssueAttachmentResponse,
} from '@wztk/contracts';

import type { RequestWithContext } from '../../common/types/request-with-context';
import { AccessTokenGuard } from '../auth/guards/access-token.guard';
import { PermissionCodes } from '../authorization/authorization.constants';
import { RequirePermission } from '../authorization/decorators/require-permission.decorator';
import { PermissionGuard } from '../authorization/guards/permission.guard';
import {
  type ImageUpload,
  IssueAttachmentsService,
  ISSUE_IMAGE_MAX_BYTES,
} from './issue-attachments.service';

@Controller('projects/:projectId/issues/:issueId/attachments')
@UseGuards(AccessTokenGuard, PermissionGuard)
export class IssueAttachmentsController {
  constructor(private readonly attachments: IssueAttachmentsService) {}

  @Get()
  @RequirePermission(PermissionCodes.ISSUE_READ)
  async list(
    @Req() request: RequestWithContext,
    @Param('projectId') projectId: string,
    @Param('issueId') issueId: string,
  ): Promise<IssueAttachmentListResponse> {
    return {
      data: await this.attachments.list(request.user!, projectId, issueId),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Post()
  @RequirePermission(PermissionCodes.ISSUE_CREATE)
  @UseInterceptors(
    FileInterceptor('image', {
      limits: { fileSize: ISSUE_IMAGE_MAX_BYTES, files: 1, fields: 0 },
      // New browsers supply UTF-8 filenames in multipart uploads.
      defParamCharset: 'utf8',
    }),
  )
  async upload(
    @Req() request: RequestWithContext,
    @Param('projectId') projectId: string,
    @Param('issueId') issueId: string,
    @UploadedFile() image?: ImageUpload,
  ): Promise<IssueAttachmentResponse> {
    return {
      data: await this.attachments.upload(
        request.user!,
        projectId,
        issueId,
        image,
      ),
      meta: { request_id: request.requestId ?? 'missing-request-id' },
    };
  }

  @Get(':attachmentId/content')
  @RequirePermission(PermissionCodes.ISSUE_READ)
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async download(
    @Req() request: RequestWithContext,
    @Param('projectId') projectId: string,
    @Param('issueId') issueId: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    const { bytes, mimeType } = await this.attachments.download(
      request.user!,
      projectId,
      issueId,
      attachmentId,
    );
    return new StreamableFile(bytes, {
      type: mimeType,
      disposition: 'attachment',
      length: bytes.byteLength,
    });
  }
}
