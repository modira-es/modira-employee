/**
 * Escapa una celda CSV y neutraliza la inyección de fórmulas.
 *
 * Excel y LibreOffice ejecutan como fórmula una celda que empieza por
 * =, +, -, @, tabulador o retorno de carro (p. ej. =HYPERLINK(...) o DDE).
 * Los textos de facturas, gastos y nóminas pueden venir de clientes o
 * proveedores, así que se antepone un apóstrofo. Los números puros
 * (incluidos negativos) se dejan intactos para no romper los importes.
 */
export function csvSafeCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  const isPlainNumber = /^-?\d+(?:[.,]\d+)?$/.test(text);
  if (!isPlainNumber && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}
