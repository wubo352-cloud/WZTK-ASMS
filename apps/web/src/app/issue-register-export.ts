// Inspect the first meaningful character, while preserving the original value
// and guarding leading tabs and newlines that spreadsheet readers may strip.
const formulaPrefix = /^[\s\p{Cc}\p{Cf}]*[=+@＝＋－＠\t\r\n-]/u;

export function serializeIssueRegisterCsv(
  rows: readonly (readonly string[])[],
): string {
  const records = rows.map((row) =>
    row
      .map((cell) => {
        const safeCell = formulaPrefix.test(cell) ? "'" + cell : cell;
        return '"' + safeCell.replaceAll('"', '""') + '"';
      })
      .join(','),
  );

  return '\uFEFF' + records.join('\r\n');
}

export function downloadIssueRegisterCsv(
  filename: string,
  rows: readonly (readonly string[])[],
): void {
  const link = document.createElement('a');
  const file = new Blob([serializeIssueRegisterCsv(rows)], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(file);

  try {
    link.href = url;
    link.download = filename;
    link.hidden = true;
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    // Give the browser time to start the download before disposing of the URL.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
