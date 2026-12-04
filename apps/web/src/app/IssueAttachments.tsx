import type { IssueAttachmentSummary } from '@wztk/contracts';
import { isAxiosError } from 'axios';
import { type FormEvent, useEffect, useRef, useState } from 'react';

import {
  errorMessage,
  fetchIssueAttachmentImage,
  fetchIssueAttachments,
  uploadIssueAttachment,
} from '../shared/api/client';
import './issue-attachments.css';

const maxBytes = 4 * 1024 * 1024;
const preferredBytes = 768 * 1024;
const imageFormats = ['image/jpeg', 'image/png', 'image/webp'];

interface TransferProgress {
  readonly loaded: number;
  readonly total?: number;
}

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
  const [listError, setListError] = useState('');
  const [listVersion, setListVersion] = useState(0);
  const [source, setSource] = useState<File>();
  const [prepared, setPrepared] = useState<File>();
  const [phase, setPhase] = useState<'idle' | 'preparing' | 'uploading'>(
    'idle',
  );
  const [progress, setProgress] = useState<TransferProgress>();
  const [loadingImage, setLoadingImage] = useState<string>();
  const [notice, setNotice] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ url: string; label: string }>();
  const listRequest = useRef<AbortController>(null);
  const uploadRequest = useRef<AbortController>(null);
  const previewRequest = useRef<AbortController>(null);

  const busy = phase !== 'idle';

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    listRequest.current = controller;
    void fetchIssueAttachments(projectId, issueId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setImages(result);
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setListError(errorMessage(caught));
      });
    return () => controller.abort();
  }, [open, projectId, issueId, listVersion]);

  useEffect(
    () => () => {
      previewRequest.current?.abort();
      uploadRequest.current?.abort();
      uploadRequest.current = null;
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
    if (uploadRequest.current) return;
    if (!source?.size) {
      setUploadError('请选择现场照片或报警截图。');
      return;
    }
    const form = event.currentTarget;
    const controller = new AbortController();
    uploadRequest.current = controller;
    setUploadError('');
    setNotice('');
    setProgress(undefined);
    setPhase(prepared ? 'uploading' : 'preparing');
    try {
      const file = prepared ?? (await prepareImage(source));
      if (controller.signal.aborted) return;
      setPrepared(file);
      setPhase('uploading');
      const record = await uploadIssueAttachment(projectId, issueId, file, {
        signal: controller.signal,
        onProgress(loaded, total) {
          if (!controller.signal.aborted) setProgress({ loaded, total });
        },
      });
      if (controller.signal.aborted) return;
      listRequest.current?.abort();
      setImages((existing) => [
        record,
        ...(existing ?? []).filter(({ id }) => id !== record.id),
      ]);
      setListError('');
      setListVersion((version) => version + 1);
      form.reset();
      setSource(undefined);
      setPrepared(undefined);
      setNotice('照片已保存到此问题。');
    } catch (caught) {
      if (!controller.signal.aborted) setUploadError(uploadFailure(caught));
    } finally {
      if (uploadRequest.current === controller) {
        uploadRequest.current = null;
        setPhase('idle');
        setProgress(undefined);
      }
    }
  }

  function cancelUpload() {
    uploadRequest.current?.abort();
    uploadRequest.current = null;
    setPhase('idle');
    setProgress(undefined);
    setNotice('已取消当前上传。图片已保留，可以重试。');
  }

  function reloadImages() {
    setListError('');
    setListVersion((version) => version + 1);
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
        }
      }}
    >
      <summary>照片与报警截图</summary>
      {open && !images && !listError && <p role="status">正在读取附件…</p>}
      {listError && (
        <div className="issue-upload-actions">
          <p role="alert" className="form-error">
            {listError}
          </p>
          <button
            type="button"
            className="button-secondary button-small"
            onClick={reloadImages}
          >
            重试读取附件
          </button>
        </div>
      )}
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
              disabled={busy}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (!file) return;
                setSource(file);
                setPrepared(undefined);
                setUploadError('');
                setNotice('');
              }}
            />
          </label>
          <small>支持 JPEG、PNG、WebP。较大的图片会在手机上缩小后上传。</small>
          {prepared && (
            <small>上传大小 {formatTransferSize(prepared.size)}</small>
          )}
          {phase === 'preparing' && <p role="status">正在准备图片…</p>}
          {phase === 'uploading' && <UploadProgress progress={progress} />}
          <div className="issue-upload-actions">
            <button type="submit" disabled={busy || !source}>
              {busy ? '上传图片中…' : prepared ? '重试上传' : '上传图片'}
            </button>
            {phase === 'uploading' && (
              <button
                type="button"
                className="button-secondary"
                onClick={cancelUpload}
              >
                取消上传
              </button>
            )}
          </div>
          {notice && <p role="status">{notice}</p>}
          {uploadError && (
            <p role="alert" className="form-error">
              {uploadError}
            </p>
          )}
        </form>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
    </details>
  );
}

function UploadProgress({ progress }: { progress?: TransferProgress }) {
  const loaded = progress?.loaded ?? 0;
  const total = progress?.total;
  const percent = total
    ? Math.min(100, Math.floor((loaded / total) * 100))
    : undefined;
  return (
    <div className="issue-upload-progress">
      <progress aria-label="上传进度" max={100} value={percent} />
      <p role="status">
        {percent === 100
          ? '图片已发送，正在等待服务器保存…'
          : total
            ? `已上传 ${formatTransferSize(loaded)} / ${formatTransferSize(total)}（${percent}%）`
            : loaded > 0
              ? `已上传 ${formatTransferSize(loaded)}`
              : '正在连接，等待上传进度…'}
      </p>
    </div>
  );
}

function formatTransferSize(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.ceil(bytes / 1024)} KB`;
}

function uploadFailure(caught: unknown): string {
  if (caught instanceof ImagePreparationError) return caught.message;
  if (isAxiosError(caught)) {
    if (caught.code === 'ECONNABORTED' || caught.code === 'ETIMEDOUT') {
      return '上传超时。图片已保留，可在网络稳定后重试。';
    }
    if (caught.code === 'ERR_NETWORK' || !caught.response) {
      return '网络连接中断。图片已保留，可在网络恢复后重试。';
    }
  }
  return `${errorMessage(caught)} 图片已保留，可重试或重新选图。`;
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
    const canKeepOriginal =
      file.size <= maxBytes &&
      photo.naturalWidth * photo.naturalHeight <= 24_000_000 &&
      imageFormats.includes(file.type);
    if (canKeepOriginal && file.size <= preferredBytes) return file;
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
    let resized = await jpegBlob(canvas, 0.86);
    if (resized && resized.size > preferredBytes) {
      const compressed = await jpegBlob(canvas, 0.72);
      if (compressed && compressed.size < resized.size) resized = compressed;
    }
    if (canKeepOriginal && (!resized || resized.size >= file.size)) return file;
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

function jpegBlob(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', quality),
  );
}
