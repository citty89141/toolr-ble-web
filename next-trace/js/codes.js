// Static choices for the report form.
// PLACEHOLDER: the dashboard error-code lists below are examples only. Replace them with
// the real code table per product line (kept here so the forms work end to end).
export const ERROR_CODES = {
  uart: ['E10', 'E11', 'E12', 'E13', 'E21', 'E22', 'E30', 'E40'],
  can: ['E21', 'E22', 'E30', 'E31', 'E32', 'E35', 'E40'],
  schaca: ['E21', 'E22', 'E30', 'E35', 'E40'],
};
/** Codes for one product line; when the line is unknown, every code once. */
export function codesFor(line) {
  if (ERROR_CODES[line]) return ERROR_CODES[line];
  return [...new Set(Object.values(ERROR_CODES).flat())].sort();
}
export const NO_CODE = 'none';

// Symptom categories (the database does not restrict this column yet).
export const CATEGORIES = [
  '無法啟動／沒電',
  '沒有助力／助力異常',
  '突然斷電',
  '儀表顯示異常',
  '噪音／抖動',
  '無法連線',
  '其他',
];
