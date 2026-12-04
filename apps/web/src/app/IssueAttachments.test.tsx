import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { IssueAttachments } from './IssueAttachments';

const api = vi.hoisted(() => ({
  fetchIssueAttachments: vi.fn(),
  fetchIssueAttachmentImage: vi.fn(),
  uploadIssueAttachment: vi.fn(),
  errorMessage: vi.fn(),
}));

vi.mock('../shared/api/client', () => api);

beforeEach(() => {
  api.fetchIssueAttachments.mockResolvedValue([]);
  vi.stubGlobal('URL', {
    createObjectURL: vi.fn(() => 'blob:image'),
    revokeObjectURL: vi.fn(),
  });
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 64;
      naturalHeight = 64;
      decode = vi.fn().mockResolvedValue(undefined);
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('preserves the same image for retry after the server response is lost', async () => {
  const image = new File(['fixture'], '报警截图.png', { type: 'image/png' });
  api.uploadIssueAttachment
    .mockRejectedValueOnce(new AxiosError('offline', 'ERR_NETWORK'))
    .mockResolvedValueOnce({
      id: 'attachment',
      filename: image.name,
      mime_type: image.type,
      file_size_bytes: image.size,
      uploader_name: '试用工程师',
      created_at: '2026-12-03T00:00:00.000Z',
    });
  const user = userEvent.setup();
  render(<IssueAttachments projectId="p1" issueId="i1" canUpload />);
  await user.click(screen.getByText('照片与报警截图'));
  await user.upload(screen.getByLabelText('选择照片或报警截图'), image);
  await user.click(screen.getByRole('button', { name: '上传图片' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('网络连接中断');
  await user.click(screen.getByRole('button', { name: '重试上传' }));
  expect(await screen.findByText('照片已保存到此问题。')).toBeVisible();
  expect(api.uploadIssueAttachment).toHaveBeenCalledTimes(2);
  expect(api.uploadIssueAttachment.mock.calls[0]?.[2]).toBe(image);
  expect(api.uploadIssueAttachment.mock.calls[1]?.[2]).toBe(image);
});

it('allows canceling a slow request without reopening the picker', async () => {
  const image = new File(['fixture'], '现场照片.png', { type: 'image/png' });
  api.uploadIssueAttachment.mockImplementationOnce(
    (_project, _issue, _image, options) =>
      new Promise((_resolve, reject) => {
        options.onProgress(50, 100);
        options.signal.addEventListener(
          'abort',
          () => reject(new Error('canceled')),
          {
            once: true,
          },
        );
      }),
  );
  const user = userEvent.setup();
  render(<IssueAttachments projectId="p1" issueId="i1" canUpload />);
  await user.click(screen.getByText('照片与报警截图'));
  await user.upload(screen.getByLabelText('选择照片或报警截图'), image);
  await user.click(screen.getByRole('button', { name: '上传图片' }));
  await waitFor(() =>
    expect(screen.getByRole('progressbar', { name: '上传进度' })).toHaveValue(
      50,
    ),
  );
  await user.click(screen.getByRole('button', { name: '取消上传' }));
  expect(
    screen.getByText('已取消当前上传。图片已保留，可以重试。'),
  ).toBeVisible();
  expect(screen.getByRole('button', { name: '重试上传' })).toBeEnabled();
  expect(api.uploadIssueAttachment.mock.calls[0]?.[3].signal.aborted).toBe(
    true,
  );
});
