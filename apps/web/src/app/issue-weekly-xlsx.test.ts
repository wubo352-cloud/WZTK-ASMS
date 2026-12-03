import { describe, expect, it } from 'vitest';

import { createIssueWeeklyXlsx } from './issue-weekly-xlsx';

describe('Weekly issue XLSX', () => {
  it('packages UTF-8 sheet text, preserves cell types, and never emits a formula for user input', () => {
    const bytes = createIssueWeeklyXlsx([
      {
        name: '问题明细',
        rows: [['=1+2', '检验工位 <A&B> 🧪', 12, '_x0041_']],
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
      '<c r="A1" t="inlineStr"><is><t xml:space="preserve">=1+2',
    );
    expect(sheet).toContain('检验工位 &lt;A&amp;B&gt; 🧪');
    expect(sheet).toContain('<c r="C1" t="n"><v>12</v></c>');
    expect(sheet).toContain('_x005F_x0041_');
    expect(sheet).not.toContain('<f');
  });
});
