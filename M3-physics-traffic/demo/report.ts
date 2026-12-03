const color = process.stdout.isTTY && process.env.NO_COLOR === undefined && process.env.TERM !== 'dumb';
const style = (code: string, text: string) => color ? `\x1b[${code}m${text}\x1b[0m` : text;

export const title = (text: string) => style('1;36', text);
export const success = (text: string) => style('32', text);
export const failure = (text: string) => style('31', text);

export function section(label: string, inputs: string) {
  console.log(`\n  ${title(label)}\n  ${inputs}`);
}

export function table(headers: string[], rows: string[][]) {
  const widths = headers.map((header, i) => Math.max(header.length, ...rows.map((row) => row[i].length)));
  const row = (cells: string[]) => cells.map((cell, i) => cell.padEnd(widths[i])).join('  ').trimEnd();
  console.log(`  ${style('1', row(headers))}`);
  console.log(`  ${widths.map((width) => '─'.repeat(width)).join('  ')}`);
  for (const cells of rows) console.log(`  ${row(cells)}`);
}

export function bar(value: number, maximum: number) {
  return maximum > 0 ? '█'.repeat(Math.round(16 * value / maximum)) : '';
}

export const decimal = (value: number, digits = 2) => value.toFixed(digits).replace('.', ',');
export const seconds = (value: number) => `${decimal(value)} sn`;
