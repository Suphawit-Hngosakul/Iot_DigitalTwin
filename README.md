# Iot_DigitalTwin — Special Project 2

ระบบเดินเก็บข้อมูลสิ่งแวดล้อมเมือง (เสียง, อุณหภูมิ, ความชื้น, แสง, GPS) ด้วยอุปกรณ์ ESP32 แบบเดินเก็บ (`IOTW-A001`, `IOTW-A002`) และแบบตั้งประจำจุด (station) รวมกับข้อมูลดาวเทียม Landsat (LST, NDVI, NDBI) และความหนาแน่นสิ่งปลูกสร้าง บนกริดกลาง 90 m เพื่อวิเคราะห์ว่าอะไรทำให้พื้นที่ร้อน แล้วแสดงเป็น layer บนแผนที่และแดชบอร์ดสถิติ (พื้นที่ศึกษา: เขตหลักสี่)

## เริ่มที่นี่

| อยากทำอะไร | อ่าน |
|---|---|
| deploy ทั้งระบบขึ้น AWS | [`docs/deploy.md`](docs/deploy.md) |
| build / flash / ตั้งค่าบอร์ด | [`iot/firmware/README.md`](iot/firmware/README.md) |
| เข้าใจข้อมูลแต่ละคอลัมน์และ path บน S3 | [`docs/data-schema.md`](docs/data-schema.md) |
| เรียก API ของเว็บ | [`cloud/api/README.md`](cloud/api/README.md) |
| พัฒนาเว็บในเครื่อง | [`web/README.md`](web/README.md) |
| เอกสารทั้งหมด | [`docs/README.md`](docs/README.md) |

## ระบบทำงานยังไง

```
                 ┌─ realtime (ทิ้งได้) ─ ws:// :8081 ──► EC2 hub ───────────────────────────► เว็บ (กราฟสด)
ESP32 ── SD card ┤
(แหล่งความจริง)  └─ CSV ทีละ 300 แถว ── HTTP :8080 ──► EC2 relay ── HTTPS ──► Lambda ingest ──► S3 raw/

S3 raw/ ── Step Functions รายชั่วโมง (Check → Validate → Transform → Verify) ──► trusted/ + curated/ (Parquet)

GEE (Landsat) ── Lambda รายวัน ──► S3 raw/satellite/ ── Step Functions ดาวเทียม ──► กริด 90 m + PNG layer
                                                                   │
            IoT + ดาวเทียม + อาคาร ── curated-merge ──► Iceberg cell_period ── analytics S1–S8

Glue + Athena ──► Lambda API ──► เว็บ (S3 static website / CloudFront)
```

- **SD card คือแหล่งความจริง:** เน็ตหลุดข้อมูลไม่หาย บอร์ดส่งย้อนหลังจาก SD ตาม cursor เอง ส่วน realtime ส่งไม่ได้ก็ทิ้ง
- บอร์ดไม่มี RAM พอทำ TLS ระหว่างอัดเสียง จึงส่ง HTTP / `ws://` ไป EC2 แล้ว EC2 ส่งต่อเป็น HTTPS (D20, D22)
- ทุกอย่างอยู่บน AWS account ของตัวเอง region `ap-southeast-2` สร้างด้วย Terraform ใน `cloud/infra/`

## โครงสร้าง repo

```
Iot_DigitalTwin/
├── iot/
│   ├── firmware/        # ESP32 Arduino sketch (บันทึก SD, อัป CSV, ส่ง realtime)
│   ├── hardware/        # ตารางขา, ไฟล์ 3D กล่อง
│   ├── tools/           # legacy_log.py แปลง log รุ่นเก่าแล้วส่งเข้า ingest
│   └── simulator/       # จำลองอุปกรณ์ (ยังไม่ได้ทำ)
├── cloud/
│   ├── ingest/          # Lambda รับ CSV → S3 raw/
│   ├── relay/           # EC2: รับ HTTP จากบอร์ด ส่งต่อ HTTPS
│   ├── realtime-hub/    # EC2: WebSocket hub ค่าสด
│   ├── pipeline/        # Step Functions + Lambda 6 ตัว รายชั่วโมง (IoT)
│   ├── satellite/       # GEE → S3 + pipeline ดาวเทียม
│   ├── analytics/       # curated-merge + สถิติ S1–S8
│   ├── api/             # API ให้เว็บ (Athena + S3)
│   ├── presign/         # ลิงก์อัป WAV (ยังไม่ได้ทำ)
│   └── infra/           # Terraform + deploy.py / post_apply.py / healthcheck.sh
├── web/                 # Vite + MapLibre + ECharts
└── docs/                # คู่มือ deploy, data schema
```

## สถานะ (2026-11-28)

| ส่วน | สถานะ |
|---|---|
| Firmware: บันทึก SD, Wi-Fi reconnect, อัป CSV ผ่าน relay + backfill, ส่ง realtime | ทำแล้ว (อัป CSV ทดสอบบนบอร์ด A001 แล้ว) |
| Cloud IoT: ingest, relay, hub, pipeline รายชั่วโมง, Glue/Athena, API | deploy แล้ว |
| ดาวเทียม: ดึง Landsat, pipeline → กริด 90 m + layer, ข้อมูลอาคาร | deploy แล้ว |
| Analytics: curated-merge (`cell_period`) + S1–S8 | deploy แล้ว |
| เว็บ: แผนที่ layer, แดชบอร์ดสถิติ, แท็บ IoT | deploy แล้ว (S3 website แบบ HTTP รอเปิด CloudFront) |
| ยังไม่ได้ทำ | อัป WAV (#20, #21), station mode ใน firmware (#39–#42), simulator (#8), สตรีมเสียงสด (M6) |

## กติกาสั้นๆ

- ห้าม commit ความลับ: `secrets.h`, `.env`, `*.pem`, `terraform.tfvars`, `terraform.tfstate*`, token ของอุปกรณ์
- ห้ามเผยแพร่ `building.shp` / `bounary.shp` (ข้อมูล กทม.) เผยแพร่ได้เฉพาะ `buildings.geojson` ที่แปลงแล้วบนเว็บ (D17, D26)
- ชื่อ branch และ commit ตาม Conventional Commits branch หลักคือ `develop`
