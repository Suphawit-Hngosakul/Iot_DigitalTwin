# docs/

สารบัญเอกสารทั้งหมดของ repo

## คู่มือ

| เอกสาร | เนื้อหา |
|---|---|
| [`deploy.md`](deploy.md) | deploy ทั้งระบบตั้งแต่บัญชี AWS ว่าง, deploy ซ้ำ, แก้ปัญหา, ลบทั้งหมด |
| [`data-schema.md`](data-schema.md) | CSV จากเครื่อง, Flags, ตาราง Parquet, batch_id, path บน S3, `devices.csv` |
| [`../iot/firmware/README.md`](../iot/firmware/README.md) | build/flash, `config.h`, คาลิเบต, Setup Mode, อัป CSV, realtime |

## แต่ละส่วนของระบบ

| ส่วน | README |
|---|---|
| อุปกรณ์ (ภาพรวม, task, การไหลของข้อมูล) | [`iot/README.md`](../iot/README.md) |
| ขาและฮาร์ดแวร์ | [`iot/hardware/README.md`](../iot/hardware/README.md) |
| cloud ภาพรวม | [`cloud/README.md`](../cloud/README.md) |
| Terraform: module, ตัวแปร, outputs | [`cloud/infra/README.md`](../cloud/infra/README.md) |
| ingest | [`cloud/ingest/README.md`](../cloud/ingest/README.md) |
| relay | [`cloud/relay/README.md`](../cloud/relay/README.md) |
| realtime hub | [`cloud/realtime-hub/README.md`](../cloud/realtime-hub/README.md) |
| pipeline IoT (+ รายการเทสต์) | [`cloud/pipeline/README.md`](../cloud/pipeline/README.md), [`tests/README.md`](../cloud/pipeline/tests/README.md) |
| ดาวเทียม | [`cloud/satellite/README.md`](../cloud/satellite/README.md), [`pipeline/README.md`](../cloud/satellite/pipeline/README.md) |
| analytics | [`cloud/analytics/README.md`](../cloud/analytics/README.md), [`curated_merge/README.md`](../cloud/analytics/curated_merge/README.md) |
| API ของเว็บ (+ หน้าทดสอบ) | [`cloud/api/README.md`](../cloud/api/README.md), [`tester/README.md`](../cloud/api/tester/README.md) |
| เว็บ | [`web/README.md`](../web/README.md) |
