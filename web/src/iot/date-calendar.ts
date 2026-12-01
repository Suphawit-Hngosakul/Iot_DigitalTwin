import { api } from "../api";
import { byId, esc } from "../utils/html";
import type { DayInfo, DaysResponse } from "../types";

const MONTHS_TH = [
  "มกราคม",
  "กุมภาพันธ์",
  "มีนาคม",
  "เมษายน",
  "พฤษภาคม",
  "มิถุนายน",
  "กรกฎาคม",
  "สิงหาคม",
  "กันยายน",
  "ตุลาคม",
  "พฤศจิกายน",
  "ธันวาคม",
];
const MONTHS_TH_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const DOW_TH = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const DOW_TH_SHORT = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
/** ◀ ▶ หาวันที่มีข้อมูลย้อน/ไปข้างหน้าได้ไกลสุดกี่เดือน */
const MAX_MONTH_HOPS = 12;

/** "2026-11" ± n เดือน */
const shiftMonth = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
};

/** สีตามจำนวนนาทีต่อวัน (ยิ่งมากยิ่งเข้ม) */
const LEVELS: { min: number; bg: string; fg: string }[] = [
  { min: 900, bg: "#0f766e", fg: "#ffffff" },
  { min: 480, bg: "#14b8a6", fg: "#ffffff" },
  { min: 120, bg: "#5eead4", fg: "#134e4a" },
  { min: 1, bg: "#ccfbf1", fg: "#134e4a" },
];
const levelOf = (minutes: number) => LEVELS.find((l) => minutes >= l.min) ?? LEVELS[LEVELS.length - 1];

/**
 * ตัวเลือกวันที่แบบปฏิทินรายเดือนที่ระบายสีวันที่มีข้อมูล (จาก /days)
 * วันที่ไม่มีข้อมูลกดไม่ได้ และปุ่ม ◀ ▶ กระโดดไปวันก่อนหน้า/ถัดไปที่มีข้อมูล
 * ใช้ได้หลายที่ด้วย prefix ของ id: `${prefix}-date` (input hidden เก็บค่า), `${prefix}-date-field`,
 * `${prefix}-date-prev`, `${prefix}-date-next`, `${prefix}-cal-pop`
 * — "iot" = แท็บ IoT › ข้อมูลย้อนหลัง, "track" = เส้นทางเดินบนแผนที่
 */
export class DateCalendar {
  private device = "";
  private viewMonth = "";
  private cache = new Map<string, Promise<DayInfo[]>>();
  private readonly input: HTMLInputElement;
  private readonly field: HTMLButtonElement;
  private readonly pop: HTMLElement;
  private readonly prevBtn: HTMLButtonElement;
  private readonly nextBtn: HTMLButtonElement;
  /** ทุกปฏิทินบนหน้า — เปิดอันหนึ่งแล้วปิดอันอื่น */
  private static all: DateCalendar[] = [];

  constructor(
    private readonly onPick: (day: string) => void,
    prefix = "iot",
  ) {
    this.input = byId<HTMLInputElement>(`${prefix}-date`);
    this.field = byId<HTMLButtonElement>(`${prefix}-date-field`);
    this.pop = byId(`${prefix}-cal-pop`);
    this.prevBtn = byId<HTMLButtonElement>(`${prefix}-date-prev`);
    this.nextBtn = byId<HTMLButtonElement>(`${prefix}-date-next`);
    DateCalendar.all.push(this);

    this.field.onclick = (e) => {
      e.stopPropagation();
      if (this.pop.classList.contains("hidden")) this.open();
      else this.close();
    };
    this.prevBtn.onclick = () => this.jump(-1);
    this.nextBtn.onclick = () => this.jump(1);
    this.pop.onclick = (e) => e.stopPropagation();
    document.addEventListener("click", () => this.close());
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") this.close();
    });
  }

  get value() {
    return this.input.value;
  }

  /** ตั้งเครื่องที่ใช้ดึง /days (เปลี่ยนเครื่อง = ล้าง cache) */
  setDevice(device: string) {
    if (device !== this.device) {
      this.device = device;
      this.cache.clear();
    }
  }

  /** ตั้งวันที่โดยไม่เรียก onPick (ใช้ตอนโหลดครั้งแรก/เปลี่ยนเครื่อง) */
  set(day: string) {
    this.input.value = day;
    this.viewMonth = day.slice(0, 7);
    void this.refreshField();
    if (!this.pop.classList.contains("hidden")) void this.render();
  }

  private pick(day: string) {
    this.set(day);
    this.close();
    this.onPick(day);
  }

  private days(month: string): Promise<DayInfo[]> {
    const key = `${this.device}|${month}`;
    let p = this.cache.get(key);
    if (!p) {
      p = api<DaysResponse>("/days", { device: this.device, month })
        .then((r) => r.days)
        .catch(() => {
          this.cache.delete(key); // ลองใหม่ได้ครั้งหน้า
          return [];
        });
      this.cache.set(key, p);
    }
    return p;
  }

  private label(day: string) {
    const d = new Date(day + "T00:00:00Z");
    return `${DOW_TH_SHORT[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS_TH_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  }

  private async refreshField() {
    const day = this.input.value;
    if (!day) {
      this.field.textContent = "เลือกวันที่";
      return;
    }
    this.field.textContent = this.label(day);
    if (!this.device) return;
    const info = (await this.days(day.slice(0, 7))).find((d) => d.date === day);
    if (this.input.value !== day) return; // ผู้ใช้เปลี่ยนวันไปแล้วระหว่างรอ
    this.field.innerHTML = `${esc(this.label(day))} <span class="cal-field-sub">· ${
      info ? `${info.minutes.toLocaleString()} นาที` : "ไม่มีข้อมูล"
    }</span>`;
  }

  /** ◀ (-1) / ▶ (+1): วันก่อนหน้า/ถัดไปที่มีข้อมูล ค้นข้ามเดือนได้ไม่เกิน MAX_MONTH_HOPS */
  private async jump(dir: -1 | 1) {
    const cur = this.input.value;
    if (!cur || !this.device) return;
    const btn = dir < 0 ? this.prevBtn : this.nextBtn;
    btn.disabled = true;
    try {
      let month = cur.slice(0, 7);
      for (let hop = 0; hop <= MAX_MONTH_HOPS; hop++) {
        const list = (await this.days(month)).map((d) => d.date);
        const hit = dir < 0 ? list.filter((d) => d < cur).pop() : list.find((d) => d > cur);
        if (hit) {
          this.pick(hit);
          return;
        }
        month = shiftMonth(month, dir);
      }
      btn.title = dir < 0 ? "ไม่พบวันที่มีข้อมูลก่อนหน้านี้" : "ไม่พบวันที่มีข้อมูลหลังจากนี้";
    } finally {
      btn.disabled = false;
    }
  }

  private open() {
    DateCalendar.all.filter((c) => c !== this).forEach((c) => c.close());
    this.viewMonth = (this.input.value || new Date().toISOString()).slice(0, 7);
    this.pop.classList.remove("hidden");
    void this.render();
  }

  private close() {
    this.pop.classList.add("hidden");
  }

  private async render() {
    const month = this.viewMonth;
    const [y, m] = month.split("-").map(Number);
    const head = `<div class="cal-head">
        <button type="button" class="cal-nav" data-nav="-1" aria-label="เดือนก่อนหน้า">‹</button>
        <span>${MONTHS_TH[m - 1]} ${y}</span>
        <button type="button" class="cal-nav" data-nav="1" aria-label="เดือนถัดไป">›</button>
      </div>`;
    const legend = `<div class="cal-legend">น้อย ${[...LEVELS]
      .reverse()
      .map((l) => `<i style="background:${l.bg}"></i>`)
      .join("")} มาก (นาทีต่อวัน) <i class="none"></i> ไม่มีข้อมูล</div>`;
    this.pop.innerHTML = head + `<div class="cal-grid cal-loading">กำลังโหลด…</div>` + legend;
    this.bindNav();

    const byDate = new Map((await this.days(month)).map((d) => [d.date, d]));
    if (this.viewMonth !== month || this.pop.classList.contains("hidden")) return;

    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const nDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
    let cells = DOW_TH.map((d) => `<div class="cal-dow">${d}</div>`).join("");
    cells += `<div class="cal-blank"></div>`.repeat(first);
    for (let d = 1; d <= nDays; d++) {
      const date = `${month}-${String(d).padStart(2, "0")}`;
      const info = byDate.get(date);
      const sel = date === this.input.value ? " sel" : "";
      if (info) {
        const lv = levelOf(info.minutes);
        cells += `<button type="button" class="cal-day${sel}" data-day="${date}" style="background:${lv.bg};color:${lv.fg}"
          title="${d} ${MONTHS_TH_SHORT[m - 1]} · ${info.minutes.toLocaleString()} นาที · ${info.hours} ชั่วโมง">${d}<small>${info.minutes}′</small></button>`;
      } else {
        cells += `<div class="cal-day none${sel}" title="ไม่มีข้อมูล">${d}</div>`;
      }
    }
    const grid = this.pop.querySelector(".cal-grid")!;
    grid.classList.remove("cal-loading");
    grid.innerHTML = cells;
    if (!byDate.size) grid.insertAdjacentHTML("beforeend", `<div class="cal-empty">เดือนนี้ไม่มีข้อมูล</div>`);
    grid.querySelectorAll<HTMLButtonElement>("button[data-day]").forEach((b) => {
      b.onclick = () => this.pick(b.dataset.day!);
    });
  }

  private bindNav() {
    this.pop.querySelectorAll<HTMLButtonElement>("[data-nav]").forEach((b) => {
      b.onclick = () => {
        this.viewMonth = shiftMonth(this.viewMonth, Number(b.dataset.nav));
        void this.render();
      };
    });
  }
}
