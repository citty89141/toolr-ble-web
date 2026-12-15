// Static choices for the report form.
// The codes a rider can read on the display, per product line. Keep them in step with their sources:
//   UART: ebike_g431 Dev_EndexUART App/Src/bike_km5s.c (bike5s_err). The same code means another fault when the
//         headlight is on, so both meanings are shown.
//   CAN / Schaca: the Err codes of the KD display = ToolR App app/js/qc-codes.js ERR_CODES (same table as the analyzer).
//         A display of another brand shows its own codes: the form also offers 沒有錯誤碼／不確定.
const CAN_CODES = {
  E50: '過電流', E51: '過電壓', E52: '低電壓', E53: '控制器電路錯誤', E54: '馬達霍爾異常', E55: '馬達相線異常', E56: '電子鎖異常',
  E57: '踏頻感測器異常', E58: '力矩感測器異常', E59: '油門異常', E60: '霍爾換相異常', E61: '通訊異常', E62: '控制器過溫',
  E63: '馬達過溫', E64: '馬達堵轉', E65: '輪鼓鎖異常', E66: '速度感測器異常',
};
const UART_CODES = {
  E21: '大燈關：過電流／大燈開：速度感測器異常', E22: '大燈關：控制器過溫／大燈開：馬達過溫', E23: '大燈關：馬達霍爾異常／大燈開：低電壓',
  E24: '大燈關：力矩感測器異常／大燈開：過電壓', E25: '其他故障', E26: '馬達堵轉（大燈關）',
};
export const ERROR_CODES = { uart: UART_CODES, can: CAN_CODES, schaca: CAN_CODES };
const ALL_CODES = { ...UART_CODES, ...CAN_CODES };   // no code is in both tables
/** Codes for one product line; when the line is unknown, every code once. */
export const codesFor = (line) => Object.keys(ERROR_CODES[line] || ALL_CODES).sort();
/** 'E50' → 'E50 過電流'; a code that is not in the tables stays as it is. */
export const codeLabel = (code) => (ALL_CODES[code] ? `${code} ${ALL_CODES[code]}` : code);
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
