/** ตัวช่วยของค่าราย cell จาก /grid และ /grid/{cell_id} (ใช้ทั้ง Dashboard ของเซลล์และหน้าสถิติ) */

export type CellRow = Record<string, number | string | null>;

/** เซลล์มีอุณหภูมิอากาศจาก IoT (ผ่านเกณฑ์ ≥ 5 นาทีใน cell_period แล้ว) */
export const hasIot = (o: CellRow) => o.air_temp_mean != null && Number(o.n_iot_minutes ?? 0) > 0;

/** ส่วนต่างอากาศ IoT − LST (null ถ้าขาดค่าใดค่าหนึ่ง) */
export function airMinusLst(o: CellRow): number | null {
  const air = o.air_temp_mean;
  const lst = o.lst_mean;
  return typeof air === "number" && typeof lst === "number" ? air - lst : null;
}
