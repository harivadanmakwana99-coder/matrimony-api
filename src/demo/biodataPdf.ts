/**
 * Tiny dependency-free PDF writer for demo biodata documents (Latin text only;
 * real members upload their own PDFs).
 */

const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`).replace(/[^\x20-\x7e]/g, '?');

export interface BiodataPdfInput {
  name: string;
  rows: Array<[string, string]>;
  about: string;
}

function wrap(text: string, width = 82): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if ((line + ' ' + word).trim().length > width) {
      out.push(line.trim());
      line = word;
    } else line += ` ${word}`;
  }
  if (line.trim()) out.push(line.trim());
  return out;
}

export function biodataPdf(b: BiodataPdfInput): Buffer {
  const ops: string[] = [];
  // header band
  ops.push('0.62 0.07 0.22 rg 0 742 612 50 re f');
  ops.push('BT /F2 20 Tf 1 1 1 rg 50 760 Td (|| Shree Ganeshay Namah ||   BIODATA) Tj ET');
  ops.push(`BT /F2 22 Tf 0.62 0.07 0.22 rg 50 700 Td (${esc(b.name)}) Tj ET`);
  ops.push('0.83 0.63 0.09 RG 2 w 50 688 m 562 688 l S');

  let y = 660;
  for (const [k, v] of b.rows) {
    ops.push(`BT /F2 11 Tf 0.3 0.2 0.2 rg 50 ${y} Td (${esc(k)}) Tj ET`);
    ops.push(`BT /F1 11 Tf 0.1 0.1 0.1 rg 210 ${y} Td (${esc(v)}) Tj ET`);
    y -= 22;
  }
  y -= 10;
  ops.push(`BT /F2 13 Tf 0.62 0.07 0.22 rg 50 ${y} Td (About) Tj ET`);
  y -= 20;
  for (const line of wrap(b.about)) {
    ops.push(`BT /F1 11 Tf 0.1 0.1 0.1 rg 50 ${y} Td (${esc(line)}) Tj ET`);
    y -= 16;
  }
  ops.push('BT /F1 9 Tf 0.5 0.5 0.5 rg 50 40 Td (Demo biodata generated for UI testing - not a real person.) Tj ET');
  const content = ops.join('\n');

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}
