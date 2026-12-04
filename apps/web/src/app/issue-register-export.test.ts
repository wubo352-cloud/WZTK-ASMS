import { describe, expect, it, vi } from 'vitest';

import {
  downloadIssueRegisterCsv,
  serializeIssueRegisterCsv,
} from './issue-register-export';

describe('issue register CSV', () => {
  it('writes an Excel-readable UTF-8 header and preserves plain values', () => {
    expect(
      serializeIssueRegisterCsv([
        ['问题编号', '责任人', '序号'],
        ['ISS-001', '王工', '123'],
        ['ISS-002', '', '0'],
      ]),
    ).toBe(
      '\uFEFF"问题编号","责任人","序号"\r\n"ISS-001","王工","123"\r\n"ISS-002","","0"',
    );
  });

  it('keeps commas, quotes, and embedded line breaks inside a single cell', () => {
    expect(
      serializeIssueRegisterCsv([
        ['问题描述', '备注'],
        ['检查,复测"已完成"\r\n保留换行\n继续', '普通内容'],
      ]),
    ).toBe(
      '\uFEFF"问题描述","备注"\r\n"检查,复测""已完成""\r\n保留换行\n继续","普通内容"',
    );
  });

  it.each([
    '=1+2',
    '+1+2',
    '-1+2',
    '@SUM(1)',
    '＝1+2',
    '＋1+2',
    '－1+2',
    '＠SUM(1)',
    ' \u00a0=1+2',
    '\u200b\u0000＋1+2',
    '\t普通内容',
    '\r普通内容',
    '\n普通内容',
  ])('encodes a spreadsheet formula prefix in %j as text', (cell) => {
    expect(serializeIssueRegisterCsv([[cell]])).toBe('\uFEFF"\'' + cell + '"');
  });

  it('does not allow a quoted description to start a new cell', () => {
    expect(serializeIssueRegisterCsv([['备注",=1+2']])).toBe(
      '\uFEFF"备注"",=1+2"',
    );
  });

  it('starts the download with a Blob and defers revoking its temporary URL', () => {
    vi.useFakeTimers();
    const url = 'blob:http://localhost/issue-register';
    const createObjectURL = vi.fn(() => url);
    const revokeObjectURL = vi.fn();
    vi.stubGlobal(
      'URL',
      class extends URL {
        static createObjectURL = createObjectURL;
        static revokeObjectURL = revokeObjectURL;
      },
    );
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        expect(this).toBeInTheDocument();
        expect(this.download).toBe('问题台账.csv');
        expect(this.href).toBe(url);
      });

    try {
      downloadIssueRegisterCsv('问题台账.csv', [['问题编号'], ['ISS-001']]);

      expect(createObjectURL).toHaveBeenCalledExactlyOnceWith(expect.any(Blob));
      expect(click).toHaveBeenCalledOnce();
      expect(document.querySelector('a[download="问题台账.csv"]')).toBeNull();
      expect(revokeObjectURL).not.toHaveBeenCalled();
      vi.runAllTimers();
      expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith(url);
    } finally {
      click.mockRestore();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
