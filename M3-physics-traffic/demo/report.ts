export type Cell = string | { value: number; maximum: number };

export type ReportBlock =
  | { kind: 'section'; label: string; inputs: string }
  | { kind: 'table'; headers: string[]; rows: Cell[][]; inputColumns: number }
  | { kind: 'note'; text: string };

export function createReport() {
  const blocks: ReportBlock[] = [];
  return {
    blocks,
    section(label: string, inputs: string) {
      blocks.push({ kind: 'section', label, inputs });
    },
    table(headers: string[], rows: Cell[][], inputColumns = 1) {
      blocks.push({ kind: 'table', headers, rows, inputColumns });
    },
    note(text: string) {
      blocks.push({ kind: 'note', text });
    },
  };
}

export type Report = ReturnType<typeof createReport>;

export const bar = (value: number, maximum: number): Cell => ({ value, maximum });
export const decimal = (value: number, digits = 2) => value.toFixed(digits).replace('.', ',');
export const seconds = (value: number) => `${decimal(value)} sn`;
