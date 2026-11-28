/**
 * ส่งต่อข้อความ realtime จาก hub (iot-live) ให้ส่วนอื่นของเว็บ เช่น หมุดตำแหน่งปัจจุบันบนแผนที่
 * ส่งทุกเครื่อง ไม่กรองตามเครื่องที่เลือกในแท็บ IoT
 */
export interface LiveReading {
  deviceId: string;
  /** null เมื่อ GPS ไม่ valid หรือพิกัดใช้ไม่ได้ */
  lat: number | null;
  lon: number | null;
  ts: string;
  /** ข้อความ hub ทั้งก้อน (ใช้แสดงค่าเซนเซอร์ใน popup) */
  raw: Record<string, unknown>;
  receivedAt: number;
}

type Listener = (r: LiveReading) => void;
const listeners = new Set<Listener>();

export function onLiveReading(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emitLiveReading(r: LiveReading) {
  listeners.forEach((fn) => fn(r));
}

/** พิกัดจากข้อความ hub ใช้ได้เมื่อ gps_valid เป็นจริง, เป็นตัวเลข และไม่ใช่ 0,0 */
export function validFix(msg: Record<string, unknown>): [number, number] | null {
  const gv = msg.gps_valid;
  if (gv !== undefined && !(gv === true || Number(gv) === 1)) return null;
  if (msg.lat == null || msg.lon == null) return null;
  const lat = Number(msg.lat);
  const lon = Number(msg.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat === 0 && lon === 0) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return [lat, lon];
}
