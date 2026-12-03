import type { Cell, ReportBlock } from './report.js';

const color = process.stdout.isTTY && process.env.NO_COLOR === undefined && process.env.TERM !== 'dumb';
const style = (code: string, text: string) => color ? `\x1b[${code}m${text}\x1b[0m` : text;

export const title = (text: string) => style('1;36', text);
export const success = (text: string) => style('32', text);
export const failure = (text: string) => style('31', text);

function formatCell(cell: Cell): string {
  if (typeof cell === 'string') return cell;
  return cell.maximum > 0 ? '█'.repeat(Math.round(16 * cell.value / cell.maximum)) : '';
}

function table(headers: string[], cells: Cell[][]) {
  const rows = cells.map((row) => row.map(formatCell));
  const widths = headers.map((header, i) => Math.max(header.length, ...rows.map((row) => row[i].length)));
  const row = (values: string[]) => values.map((value, i) => value.padEnd(widths[i])).join('  ').trimEnd();
  console.log(`  ${style('1', row(headers))}`);
  console.log(`  ${widths.map((width) => '─'.repeat(width)).join('  ')}`);
  for (const values of rows) console.log(`  ${row(values)}`);
}

export function printReport(blocks: ReportBlock[]) {
  for (const block of blocks) {
    switch (block.kind) {
      case 'section':
        console.log(`\n  ${title(block.label)}\n  ${block.inputs}`);
        break;
      case 'table':
        table(block.headers, block.rows);
        break;
      case 'note':
        console.log(`  ${block.text}`);
        break;
    }
  }
}
