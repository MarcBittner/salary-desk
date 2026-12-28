import { parse } from 'csv-parse/sync';
import { unzipSync } from 'fflate';
import { readSheet } from 'read-excel-file/node';
import writeXlsxFile from 'write-excel-file/node';
import { invalid } from './errors.ts';

export type Cell = string | number | null;

const MAX_UNPACKED_BYTES = 60_000_000;
const RUNS_AS_FORMULA = /^[=+\-@\t\r]/;

export async function readTable(file: Buffer, filename: string): Promise<string[][]> {
  if (file.length === 0) throw invalid('The file is empty');
  return /\.xlsx$/i.test(filename) ? readWorkbook(file) : readCsv(file);
}

async function readWorkbook(file: Buffer): Promise<string[][]> {
  const refused = invalid('This is not a readable .xlsx workbook. Save it again from Excel, or save it as CSV UTF-8');
  let unpackedBytes = 0;
  try {
    // Only the directory of the archive is read here, so a file that unpacks to gigabytes is refused before it does.
    unzipSync(file, {
      filter: (entry) => {
        unpackedBytes += entry.originalSize;
        return false;
      },
    });
  } catch {
    throw refused;
  }
  if (unpackedBytes > MAX_UNPACKED_BYTES) throw invalid('This workbook is too large. Split it into smaller files');
  try {
    const rows = await readSheet(file);
    return rows.map((row) => row.map(cellText));
  } catch {
    throw refused;
  }
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return ownText(String(value));
}

function readCsv(file: Buffer): string[][] {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(file);
  } catch {
    throw invalid('This file is not UTF-8 text. In Excel choose "CSV UTF-8" or save it as .xlsx');
  }
  const header = text.slice(0, text.search(/\r?\n|$/));
  const count = (delimiter: string) => header.split(delimiter).length;
  const delimiter = [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0]!;
  try {
    const rows: string[][] = parse(text, { delimiter, relax_column_count: true, skip_empty_lines: false });
    return rows.map((row) => row.map(ownText));
  } catch (error) {
    throw invalid(`This CSV cannot be read: ${error instanceof Error ? error.message : 'broken format'}`);
  }
}

/** Undoes the apostrophe that `writeCsv` puts in front, so an exported file comes back unchanged. */
function ownText(text: string): string {
  const trimmed = text.trim();
  return trimmed.startsWith("'") && RUNS_AS_FORMULA.test(trimmed.slice(1)) ? trimmed.slice(1) : trimmed;
}

/** Text that starts like a formula would be run by the spreadsheet that opens the file. */
function csvCell(cell: Cell): string {
  if (cell === null) return '';
  if (typeof cell === 'number') return String(cell);
  const safe = RUNS_AS_FORMULA.test(cell) ? `'${cell}` : cell;
  return /[",\r\n;]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function writeCsv(rows: Cell[][]): Buffer {
  // Excel only recognises UTF-8 by the byte order mark.
  return Buffer.from(`\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`);
}

export async function writeWorkbook(rows: Cell[][]): Promise<Buffer> {
  const [header = [], ...body] = rows;
  const sheet = [
    header.map((title) => ({ value: String(title), type: String, fontWeight: 'bold' as const })),
    ...body.map((row) =>
      row.map((cell) =>
        cell === null ? null : typeof cell === 'number' ? { value: cell, type: Number } : { value: cell, type: String },
      ),
    ),
  ];
  return writeXlsxFile(sheet, {
    sheet: 'Employees',
    stickyRowsCount: 1,
    columns: header.map((title) => ({ width: Math.max(14, String(title).length + 2) })),
  }).toBuffer();
}
