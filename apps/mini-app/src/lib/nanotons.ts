/**
 * Целочисленные nanotons: 1 TON = 1_000_000_000 nanotons.
 * Никаких float в расчётах — только integer arithmetic.
 */

export const NANOTONS_PER_TON = 1_000_000_000;

/**
 * Форматирует nanotons в строку TON без потери точности для UI
 * (целая часть + дробная из остатка nanotons).
 */
export function formatNanotons(
  nanotons: number,
  options: { fractionDigits?: number; withSign?: boolean } = {},
): string {
  const { fractionDigits = 2, withSign = false } = options;
  if (!Number.isInteger(nanotons)) {
    throw new Error('nanotons must be an integer');
  }

  const negative = nanotons < 0;
  const abs = Math.abs(nanotons);
  const whole = Math.floor(abs / NANOTONS_PER_TON);
  const frac = abs % NANOTONS_PER_TON;

  const scale = 10 ** fractionDigits;
  const fracScaled = Math.floor((frac * scale) / NANOTONS_PER_TON);
  const fracStr = String(fracScaled).padStart(fractionDigits, '0');

  const body =
    fractionDigits > 0 ? `${whole}.${fracStr}` : String(whole);

  if (withSign) {
    if (nanotons > 0) return `+${body}`;
    if (nanotons < 0) return `−${body}`;
    return body;
  }

  return negative ? `−${body}` : body;
}

/** Строка вида `12.50 TON` / `+1.00 TON`. */
export function formatTonLabel(
  nanotons: number,
  options: { fractionDigits?: number; withSign?: boolean } = {},
): string {
  return `${formatNanotons(nanotons, options)} TON`;
}

/** Безопасный литерал: целые TON → nanotons. */
export function tonIntegerToNanotons(tons: number): number {
  if (!Number.isInteger(tons) || tons < 0) {
    throw new Error('tons must be a non-negative integer');
  }
  return tons * NANOTONS_PER_TON;
}

/**
 * Демо-хелпер для фиксированных дробных сумм из ТЗ/макетов
 * (например 12.50 TON). Принимает только конечное число знаков ≤ 9.
 */
export function demoTonLiteralToNanotons(tonsLiteral: string): number {
  const match = /^(\d+)(?:\.(\d{1,9}))?$/.exec(tonsLiteral.trim());
  if (!match) {
    throw new Error(`invalid TON literal: ${tonsLiteral}`);
  }
  const whole = Number(match[1]);
  const fracRaw = match[2] ?? '';
  const fracPadded = (fracRaw + '000000000').slice(0, 9);
  return whole * NANOTONS_PER_TON + Number(fracPadded);
}

/** Минимум пополнения / вывода в UI и контракте: 1 TON. */
export const MIN_WALLET_AMOUNT_NANOTONS = NANOTONS_PER_TON;

/**
 * Парсит пользовательский ввод суммы TON в целочисленные nanotons.
 * Допускает `,` или `.` как разделитель; до 9 знаков после точки.
 * Пустая / невалидная строка → `null`.
 */
export function parseTonInputToNanotons(input: string): number | null {
  const trimmed = input.trim().replace(',', '.');
  if (!trimmed) return null;
  const match = /^(\d+)(?:\.(\d{0,9}))?$/.exec(trimmed);
  if (!match) return null;
  const whole = Number(match[1]);
  const fracRaw = match[2] ?? '';
  if (!Number.isInteger(whole) || whole < 0) return null;
  if (fracRaw.length === 0 && trimmed.endsWith('.')) return null;
  const fracPadded = (fracRaw + '000000000').slice(0, 9);
  return whole * NANOTONS_PER_TON + Number(fracPadded);
}

/** Обратное к parse: nanotons → строка для input без потери (до 9 знаков). */
export function nanotonsToInputString(nanotons: number): string {
  if (!Number.isInteger(nanotons) || nanotons < 0) {
    throw new Error('nanotons must be a non-negative integer');
  }
  const whole = Math.floor(nanotons / NANOTONS_PER_TON);
  const frac = nanotons % NANOTONS_PER_TON;
  if (frac === 0) return String(whole);
  const fracStr = String(frac).padStart(9, '0').replace(/0+$/, '');
  return `${whole}.${fracStr}`;
}
