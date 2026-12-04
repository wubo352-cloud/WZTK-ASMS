import { describe, expect, it, vi } from 'vitest';

import {
  createIssueWeeklyXlsx,
  prepareIssueWeeklyDownload,
} from './issue-weekly-xlsx';

describe('Weekly issue XLSX', () => {
  it('packages UTF-8 sheet text, preserves cell types, and never emits a formula for user input', () => {
    const bytes = createIssueWeeklyXlsx([
      {
        name: '问题明细',
        rows: [['=1+2', '检验工位 <A&B> 🧪', 12, '_x0041_']],
        columnWidths: [24, 26, 16, 24],
      },
    ]);
    const view = new DataView(bytes.buffer);
    const files = new Map<string, string>();
    let offset = 0;
    const decoder = new TextDecoder();
    while (view.getUint32(offset, true) === 0x04034b50) {
      const payloadSize = view.getUint32(offset + 18, true);
      const nameLength = view.getUint16(offset + 26, true);
      const pathStart = offset + 30;
      const payloadStart = pathStart + nameLength;
      offset = payloadStart + payloadSize;
      files.set(
        decoder.decode(bytes.subarray(pathStart, payloadStart)),
        decoder.decode(bytes.subarray(payloadStart, offset)),
      );
    }

    expect(view.getUint32(offset, true)).toBe(0x02014b50);
    expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
    expect(view.getUint32(bytes.length - 6, true)).toBe(offset);
    expect(files.get('xl/workbook.xml')).toContain('name="问题明细"');
    const sheet = files.get('xl/worksheets/sheet1.xml');
    expect(sheet).toContain(
      '<col min="2" max="2" width="26" customWidth="1"/>',
    );
    expect(sheet).toContain('</cols><sheetData>');
    expect(sheet).toContain(
      '<c r="A1" t="inlineStr"><is><t xml:space="preserve">=1+2',
    );
    expect(sheet).toContain('检验工位 &lt;A&amp;B&gt; 🧪');
    expect(sheet).toContain('<c r="C1" t="n"><v>12</v></c>');
    expect(sheet).toContain('_x005F_x0041_');
    expect(sheet).not.toContain('<f');
  });

  it('keeps the named File alive briefly after an activated download link is replaced', () => {
    vi.useFakeTimers();
    const createObjectURL = vi.fn(() => 'blob:weekly');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    try {
      const filename = '问题周报-2026-12-03.xlsx';
      const file = prepareIssueWeeklyDownload(filename, [
        { name: '周报摘要', rows: [['本周'], [1]] },
      ]);
      expect(file).toMatchObject({ filename, url: 'blob:weekly' });
      expect(createObjectURL).toHaveBeenCalledWith(
        expect.objectContaining({
          name: filename,
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
      );
      file.retain();
      file.release();
      vi.advanceTimersByTime(1000);
      expect(revokeObjectURL).not.toHaveBeenCalled();
      vi.advanceTimersByTime(59_000);
      expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:weekly');
      file.release();
      expect(revokeObjectURL).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
