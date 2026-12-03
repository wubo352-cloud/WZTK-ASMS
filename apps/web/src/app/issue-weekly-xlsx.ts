export type XlsxCell = string | number;

export interface XlsxSheet {
  readonly name: string;
  readonly rows: readonly (readonly XlsxCell[])[];
  readonly columnWidths?: readonly number[];
}

const xmlDeclaration =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const spreadsheetNs =
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const officeRelations =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRelations =
  'http://schemas.openxmlformats.org/package/2006/relationships';
const packageTypes =
  'http://schemas.openxmlformats.org/package/2006/content-types';
const mimeType =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function xmlText(text: string): string {
  return text
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/_x[\da-fA-F]{4}_/g, (match) => '_x005F_' + match.slice(1))
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\r', '&#13;');
}

function columnLabel(index: number): string {
  let label = '';
  for (
    let remaining = index + 1;
    remaining > 0;
    remaining = Math.floor((remaining - 1) / 26)
  ) {
    label = String.fromCharCode(65 + ((remaining - 1) % 26)) + label;
  }
  return label;
}

function sheetXml({ rows, columnWidths }: XlsxSheet): string {
  const columns = columnWidths
    ?.map((width, index) => {
      const position = index + 1;
      return `<col min="${position}" max="${position}" width="${width}" customWidth="1"/>`;
    })
    .join('');
  const data = rows
    .map((row, index) => {
      const rowNumber = index + 1;
      const cells = row
        .map((cell, column) => {
          const ref = `${columnLabel(column)}${rowNumber}`;
          if (typeof cell === 'number') {
            return `<c r="${ref}" t="n"><v>${cell}</v></c>`;
          }
          // Inline strings remain text even when the user starts with =, + or @.
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlText(cell)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowNumber}">${cells}</row>`;
    })
    .join('');
  const sizing = columns ? `<cols>${columns}</cols>` : '';
  return `${xmlDeclaration}<worksheet xmlns="${spreadsheetNs}">${sizing}<sheetData>${data}</sheetData></worksheet>`;
}

export function createIssueWeeklyXlsx(
  sheets: readonly XlsxSheet[],
): Uint8Array<ArrayBuffer> {
  const worksheets = sheets.map((sheet, index) => ({
    sheet,
    id: index + 1,
    file: `xl/worksheets/sheet${index + 1}.xml`,
  }));
  const workbookTypes = worksheets
    .map(
      ({ file }) =>
        `<Override PartName="/${file}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('');
  const workbookSheets = worksheets
    .map(
      ({ sheet, id }) =>
        `<sheet name="${xmlText(sheet.name)}" sheetId="${id}" r:id="rId${id}"/>`,
    )
    .join('');
  const workbookRelations = worksheets
    .map(
      ({ id, file }) =>
        `<Relationship Id="rId${id}" Type="${officeRelations}/worksheet" Target="${file.slice(3)}"/>`,
    )
    .join('');

  return storeZip([
    [
      '[Content_Types].xml',
      `${xmlDeclaration}<Types xmlns="${packageTypes}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${workbookTypes}</Types>`,
    ],
    [
      '_rels/.rels',
      `${xmlDeclaration}<Relationships xmlns="${packageRelations}"><Relationship Id="rId1" Type="${officeRelations}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      'xl/workbook.xml',
      `${xmlDeclaration}<workbook xmlns="${spreadsheetNs}" xmlns:r="${officeRelations}"><sheets>${workbookSheets}</sheets></workbook>`,
    ],
    [
      'xl/_rels/workbook.xml.rels',
      `${xmlDeclaration}<Relationships xmlns="${packageRelations}">${workbookRelations}</Relationships>`,
    ],
    ...worksheets.map(({ file, sheet }) => [file, sheetXml(sheet)] as const),
  ]);
}

export interface IssueWeeklyDownload {
  readonly url: string;
  readonly filename: string;
  retain(): void;
  release(): void;
}

export function prepareIssueWeeklyDownload(
  filename: string,
  sheets: readonly XlsxSheet[],
): IssueWeeklyDownload {
  const file = new File([createIssueWeeklyXlsx(sheets)], filename, {
    type: mimeType,
  });
  const url = URL.createObjectURL(file);
  let used = false;
  let released = false;
  return {
    url,
    filename,
    retain() {
      used = true;
    },
    release() {
      if (released) return;
      released = true;
      // Mobile browsers may not consume the URL until their preview/save
      // handoff runs. Keep activated links alive after changing the selection.
      if (used) window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      else URL.revokeObjectURL(url);
    },
  };
}

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit += 1) {
    crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return crc >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255]!;
  return (crc ^ 0xffffffff) >>> 0;
}

// OOXML packages use a ZIP container. STORED entries avoid compression/runtime
// dependencies and keep the local header and central directory deterministic.
function storeZip(
  entries: readonly (readonly [string, string])[],
): Uint8Array<ArrayBuffer> {
  const utf8 = new TextEncoder();
  const zipVersion = 20;
  const utf8Flag = 1 << 11;
  const dosDate = 0x0021;
  const locals: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let localSize = 0;
  let centralSize = 0;

  for (const [path, xml] of entries) {
    const name = utf8.encode(path);
    const data = utf8.encode(xml);
    const checksum = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, zipVersion, true);
    localView.setUint16(6, utf8Flag, true);
    localView.setUint16(12, dosDate, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, name.length, true);
    local.set(name, 30);

    const directory = new Uint8Array(46 + name.length);
    const directoryView = new DataView(directory.buffer);
    directoryView.setUint32(0, 0x02014b50, true);
    directoryView.setUint16(4, zipVersion, true);
    directoryView.setUint16(6, zipVersion, true);
    directoryView.setUint16(8, utf8Flag, true);
    directoryView.setUint16(14, dosDate, true);
    directoryView.setUint32(16, checksum, true);
    directoryView.setUint32(20, data.length, true);
    directoryView.setUint32(24, data.length, true);
    directoryView.setUint16(28, name.length, true);
    directoryView.setUint32(42, localSize, true);
    directory.set(name, 46);

    locals.push(local, data);
    central.push(directory);
    localSize += local.length + data.length;
    centralSize += directory.length;
  }

  const end = new Uint8Array(22);
  const footer = new DataView(end.buffer);
  footer.setUint32(0, 0x06054b50, true);
  footer.setUint16(8, entries.length, true);
  footer.setUint16(10, entries.length, true);
  footer.setUint32(12, centralSize, true);
  footer.setUint32(16, localSize, true);
  const file = new Uint8Array(localSize + centralSize + end.length);
  let offset = 0;
  for (const bytes of [...locals, ...central, end]) {
    file.set(bytes, offset);
    offset += bytes.length;
  }
  return file;
}
