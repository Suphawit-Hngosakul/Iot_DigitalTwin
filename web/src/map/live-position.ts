import maplibregl from "maplibre-gl";
import { api } from "../api";
import { CFG } from "../config";
import { onLiveReading, type LiveReading } from "../iot/live-bus";
import { fmt } from "../utils/format";
import { esc, maybeById } from "../utils/html";

const REFRESH_MS = 10_000;
/** ไม่มีข้อความ realtime ของเครื่องนี้นานกว่านี้ → ถือว่าไม่ได้ส่งสด ซ่อนหมุด */
const LIVE_STALE_MS = 60_000;

interface LiveInfo {
  devId: string;
  ts: string;
  row: Record<string, unknown>;
  coords: [number, number];
  source: "hub" | "api";
}

/**
 * หมุด "ตำแหน่งปัจจุบัน" ของเครื่องที่เลือกในแผง IoT
 * - มี hub_live_url → ใช้พิกัดจาก WebSocket hub เท่านั้น; realtime ไม่พบ GPS หรือไม่มีข้อมูลสด → ไม่แสดงหมุด
 *   (ไม่ถอยไปใช้ /latest เพราะเป็นข้อมูลหลัง pipeline ซึ่งอาจเก่าหลายวัน)
 * - ไม่มี hub → ใช้ /latest ทุก 10 วินาทีแบบเดิม
 */
export class LivePosition {
  private marker: maplibregl.Marker | null = null;
  private info: LiveInfo | null = null;
  private timer: number | null = null;
  private devId = "";
  private lastLive = new Map<string, LiveReading>();

  constructor(private map: maplibregl.Map) {
    maybeById("iot-focus-now")?.addEventListener("click", () => {
      if (this.info) {
        map.easeTo({ center: this.info.coords, zoom: Math.max(map.getZoom(), 16.5), duration: 500 });
      }
    });
    onLiveReading((r) => {
      this.lastLive.set(r.deviceId, r);
      if (r.deviceId === this.devId) this.renderLive();
    });
  }

  async refresh(devId: string) {
    if (!devId) return;
    this.devId = devId;

    if (CFG.hub_live_url) this.renderLive();
    else await this.refreshFromApi(devId);

    if (this.timer === null) {
      this.timer = window.setInterval(() => {
        const curDev = maybeById<HTMLSelectElement>("track-dev")?.value;
        if (curDev) this.refresh(curDev);
      }, REFRESH_MS);
    }
  }

  /** แสดงหมุดจากข้อความ hub ล่าสุดของเครื่องที่เลือก */
  private renderLive() {
    const devId = this.devId;
    const r = this.lastLive.get(devId);
    const nowText = maybeById("iot-now-text");
    const nowMeta = maybeById("iot-now-meta");

    if (!r || Date.now() - r.receivedAt > LIVE_STALE_MS) {
      this.clearMarker();
      if (nowText) nowText.textContent = "ยังไม่มีข้อมูล realtime จากอุปกรณ์";
      if (nowMeta) nowMeta.textContent = "แสดงเฉพาะเส้นทางเดินย้อนหลังตามวันที่เลือก";
      return;
    }
    if (r.lat == null || r.lon == null) {
      this.clearMarker();
      if (nowText) nowText.textContent = "realtime ไม่พบ GPS";
      if (nowMeta) nowMeta.textContent = `อัปเดต ${r.ts || "ล่าสุด"} · ไม่แสดงตำแหน่งบนแผนที่`;
      return;
    }

    const coords: [number, number] = [r.lon, r.lat];
    this.info = { devId, ts: r.ts, row: r.raw, coords, source: "hub" };
    this.placeMarker(devId, r.ts, coords);
    if (nowText) nowText.textContent = `${r.lat.toFixed(5)}, ${r.lon.toFixed(5)}`;
    if (nowMeta) nowMeta.textContent = `สด · WebSocket · อัปเดต ${r.ts || "ล่าสุด"}`;
  }

  private async refreshFromApi(devId: string) {
    const nowText = maybeById("iot-now-text");
    const nowMeta = maybeById("iot-now-meta");

    try {
      const latest = await api<{ row?: Record<string, unknown> }>("/latest", { device: devId });
      const r = latest.row || {};
      const lat = r.lat != null ? Number(r.lat) : null;
      const lon = r.lon != null ? Number(r.lon) : null;
      const ts = String(r.minute_local || r.ts || "");

      if (lat != null && lon != null && !Number.isNaN(lat) && !Number.isNaN(lon)) {
        this.info = { devId, ts, row: r, coords: [lon, lat], source: "api" };
        this.placeMarker(devId, ts, [lon, lat]);
        if (nowText) nowText.textContent = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
        if (nowMeta) nowMeta.textContent = `อัปเดต ${ts || "ล่าสุด"} · อุณหภูมิ ${fmt(r.temp_c_mean ?? r.temp_c, 1)} °C`;
      } else {
        this.clearMarker();
        if (nowText) nowText.textContent = "ไม่มีพิกัด GPS ในข้อมูลล่าสุด";
        if (nowMeta) nowMeta.textContent = "แสดงเฉพาะเส้นทางเดินย้อนหลังตามวันที่เลือก";
      }
    } catch {
      if (nowText) nowText.textContent = "ดึงพิกัดล่าสุดไม่สำเร็จ";
      if (nowMeta) nowMeta.textContent = "ตรวจสอบการเชื่อมต่อ /latest API";
    }
  }

  private clearMarker() {
    this.info = null;
    this.marker?.remove();
    this.marker = null;
  }

  private placeMarker(devId: string, ts: string, lngLat: [number, number]) {
    const label = `${devId} · ${ts ? ts.slice(11, 19) : "ปัจจุบัน"}`;
    if (this.marker) {
      this.marker.setLngLat(lngLat);
      const lbl = this.marker.getElement().querySelector(".iot-live-badge");
      if (lbl) lbl.textContent = label;
      return;
    }
    const el = document.createElement("div");
    el.className = "iot-live-marker";
    el.innerHTML = `<div class="iot-live-badge">${esc(label)}</div><div class="iot-live-dot"></div>`;
    el.onclick = (ev) => {
      ev.stopPropagation();
      this.showPopup();
    };
    this.marker = new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat(lngLat).addTo(this.map);
  }

  private showPopup() {
    const cur = this.info;
    if (!cur) return;
    const cr = cur.row;
    const [lon, lat] = cur.coords;
    const sensorRows = `<tr><td>แหล่งข้อมูล</td><td>${cur.source === "hub" ? "สด · WebSocket" : "/latest (หลัง pipeline)"}</td></tr>
                  <tr><td>อุณหภูมิอากาศ</td><td><b>${esc(cr.temp_c_mean ?? cr.temp_c ?? "—")} °C</b></td></tr>
                  <tr><td>ระดับเสียง</td><td>${esc(cr.db_spl_mean ?? cr.db_spl ?? "—")} dB</td></tr>`;
    new maplibregl.Popup()
      .setLngLat(cur.coords)
      .setHTML(
        `<div class="pop"><b>🔴 พิกัดปัจจุบัน ${esc(cur.devId)}</b><br>
                <table>
                  <tr><td>เวลาล่าสุด</td><td><b>${esc(cur.ts || "ล่าสุด")}</b></td></tr>
                  ${sensorRows}
                  <tr><td>พิกัด</td><td>${lat.toFixed(5)}, ${lon.toFixed(5)}</td></tr>
                </table></div>`,
      )
      .addTo(this.map);
  }
}
