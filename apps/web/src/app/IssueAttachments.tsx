import type { IssueAttachmentSummary } from '@wztk/contracts';
import { type FormEvent, useEffect, useRef, useState } from 'react';

import {
  errorMessage,
  fetchIssueAttachmentImage,
  fetchIssueAttachments,
  uploadIssueAttachment,
} from '../shared/api/client';
import './issue-attachments.css';

const maxBytes = 4 * 1024 * 1024;
const imageFormats = ['image/jpeg', 'image/png', 'image/webp'];

export function IssueAttachments({
  projectId,
  issueId,
  canUpload,
}: {
  projectId: string;
  issueId: string;
  canUpload: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [images, setImages] = useState<readonly IssueAttachmentSummary[]>();
  const [saving, setSaving] = useState(false);
  const [loadingImage, setLoadingImage] = useState<string>();
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ url: string; label: string }>();
  const previewRequest = useRef<AbortController>(null);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetchIssueAttachments(projectId, issueId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setImages(result);
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(caught));
      });
    return () => controller.abort();
  }, [open, projectId, issueId]);

  useEffect(
    () => () => {
      previewRequest.current?.abort();
    },
    [],
  );

  useEffect(() => {
    const url = preview?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [preview]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const original = new FormData(form).get('image');
    if (!(original instanceof File) || original.size === 0) {
      setError('请选择现场照片或报警截图。');
      return;
    }
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const file = await prepareImage(original);
      const record = await uploadIssueAttachment(projectId, issueId, file);
      setImages((existing) => [
        record,
        ...(existing ?? []).filter(({ id }) => id !== record.id),
      ]);
      form.reset();
      setSuccess('照片已保存到此问题。');
    } catch (caught) {
      setError(
        caught instanceof ImagePreparationError
          ? caught.message
          : errorMessage(caught),
      );
    } finally {
      setSaving(false);
    }
  }

  async function view(image: IssueAttachmentSummary) {
    const controller = new AbortController();
    previewRequest.current = controller;
    setLoadingImage(image.id);
    setError('');
    try {
      const blob = await fetchIssueAttachmentImage(
        projectId,
        issueId,
        image.id,
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setPreview({ url: URL.createObjectURL(blob), label: image.filename });
      }
    } catch (caught) {
      if (!controller.signal.aborted) setError(errorMessage(caught));
    } finally {
      if (previewRequest.current === controller) {
        previewRequest.current = null;
        setLoadingImage(undefined);
      }
    }
  }

  return (
    <details
      className="workflow-actions issue-images"
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
        if (!event.currentTarget.open) {
          previewRequest.current?.abort();
          setPreview(undefined);
          setError('');
          setSuccess('');
        }
      }}
    >
      <summary>照片与报警截图</summary>
      {open && !images && !error && <p role="status">正在读取附件…</p>}
      {images?.length === 0 && <p className="muted">暂无照片。</p>}
      {!!images?.length && (
        <ul className="issue-image-list">
          {images.map((image) => (
            <li key={image.id}>
              <div>
                <strong>{image.filename}</strong>
                <small>
                  {image.uploader_name} ·{' '}
                  {Math.max(1, Math.ceil(image.file_size_bytes / 1024))} KB
                </small>
              </div>
              <button
                type="button"
                aria-label={`查看 ${image.filename}`}
                className="button-secondary button-small"
                disabled={Boolean(loadingImage)}
                onClick={() => void view(image)}
              >
                {loadingImage === image.id ? '正在读取…' : '查看'}
              </button>
            </li>
          ))}
        </ul>
      )}
      {preview && (
        <figure className="issue-image-preview">
          <img src={preview.url} alt={preview.label} />
          <figcaption>
            <a href={preview.url} download={preview.label}>
              下载图片
            </a>
            <button
              type="button"
              className="button-secondary button-small"
              onClick={() => setPreview(undefined)}
            >
              收起预览
            </button>
          </figcaption>
        </figure>
      )}
      {canUpload && (
        <form
          className="stack-form compact-form"
          onSubmit={(event) => void upload(event)}
        >
          <label>
            选择照片或报警截图
            <input
              type="file"
              name="image"
              accept="image/*"
              required
              disabled={saving || !images}
            />
          </label>
          <small>支持 JPEG、PNG、WebP。较大的图片会在手机上缩小后上传。</small>
          <button type="submit" disabled={saving || !images}>
            {saving ? '正在保存…' : '上传图片'}
          </button>
        </form>
      )}
      {success && <p role="status">{success}</p>}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
    </details>
  );
}

class ImagePreparationError extends Error {}

async function prepareImage(file: File): Promise<File> {
  if (file.size > 24 * 1024 * 1024) {
    throw new ImagePreparationError('请选择 24 MB 以内的照片，或先缩小原图。');
  }
  const original = URL.createObjectURL(file);
  try {
    const photo = new Image();
    photo.src = original;
    await photo.decode();
    if (photo.naturalWidth === 0 || photo.naturalHeight === 0) {
      throw new Error('Empty image');
    }
    if (
      file.size <= maxBytes &&
      photo.naturalWidth * photo.naturalHeight <= 24_000_000 &&
      imageFormats.includes(file.type)
    )
      return file;
    const scale = Math.min(
      1,
      2000 / Math.max(photo.naturalWidth, photo.naturalHeight),
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(photo.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(photo.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Invalid canvas');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(photo, 0, 0, canvas.width, canvas.height);
    const resized = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.86),
    );
    if (!resized || resized.size > maxBytes) throw new Error('Image too large');
    return new File([resized], `${file.name.replace(/\.[^.]+$/, '')}.jpg`, {
      type: 'image/jpeg',
    });
  } catch {
    throw new ImagePreparationError(
      '无法读取或缩小图片。请选择 4 MB 以内的 JPEG、PNG 或 WebP 图片。',
    );
  } finally {
    URL.revokeObjectURL(original);
  }
}
