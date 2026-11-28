# cloud/pipeline (issue #11–#16)

Step Functions `iot-dt-iot-pipeline` รันทุกชั่วโมงนาทีที่ 5 เวลาไทย (EventBridge Scheduler) แปลง CSV ใน `raw/csv/` เป็น Parquet ใน `trusted/` + `curated/` (path ทั้งหมดดู [`docs/data-schema.md`](../../docs/data-schema.md)) deploy พร้อมทั้งระบบตาม [`docs/deploy.md`](../../docs/deploy.md)

```
cloud/pipeline/
├── statemachine/pipeline.asl.json
├── functions/
│   ├── plan_batches/      # สร้างรายการ batch ให้ Map (D21)
│   ├── check_batch/
│   ├── validate_batch/
│   ├── transform_batch/   # รวม raw ทุก part ของชั่วโมงเป็น Parquet 1 ไฟล์ต่อตาราง
│   ├── verify_batch/      # นับแถว raw = trusted + quarantine/rows + duplicate แล้วเขียน manifest
│   └── quarantine_batch/
├── common/        # schema.py, batch_manifest.py, batch_eval.py, devices.csv, grid.py
└── tests/         # pytest + CSV ตัวอย่าง (ดี/เสีย/ซ้ำ/ขาด)
```

## รันเทสต์

```bash
pip install -r cloud/pipeline/requirements-dev.txt
python -m pytest cloud/pipeline/tests -q
```

Lambda ทุกตัวอยู่ที่ `functions/<ชื่อ>/handler.py` และ import `common` (Terraform จะ zip `common/` ไปด้วยแบบเดียวกับ ingest)

## ลำดับใน state machine

```
PlanBatches → Map (ทีละ 4 batch) → CheckBatch
  ALREADY_PROCESSED / ALREADY_QUARANTINED / NO_DATA → จบ
  NEW / CHANGED → ValidateBatch
     PASS → TransformBatch → VerifyBatch → Published
     FAIL → QuarantineBatch → Quarantined (ลบผลที่เคย publish ของ batch นั้นด้วย)
  error ใดๆ → NotifyFailure (SNS) → PipelineFailed
```

- batch ที่ quarantine แล้วจะไม่ถูกตรวจซ้ำจนกว่าไฟล์ raw จะเปลี่ยน; ถ้าแก้สาเหตุอื่น (เช่น devices.csv) ให้สั่งรันด้วย `"mode": "force"`
- `batch_eval.py` ใช้ร่วมกันโดย Validate/Transform: อ่าน raw ชุดเดียวกันแล้วตัดสินแถวเหมือนกันทุกครั้ง จึงไม่ต้องส่ง flag รายแถวผ่าน Step Functions (จำกัด 256 KB)
- ทุกแถวดิบตกอยู่ในกลุ่มเดียว: kept / duplicate / invalid ดังนั้น `raw = trusted + duplicate + invalid` คือสิ่งที่ VerifyBatch ตรวจ
- `curated/_success/iot/<batch_id>.json` คือเครื่องหมายว่า publish แล้ว (แทน `_SUCCESS`) เก็บ `manifest_hash` ที่ CheckBatch เห็น
- Task ที่เรียก Lambda retry เองเมื่อ Lambda ตอบ 429 (`TooManyRequestsException`, บัญชีใหม่มี concurrency แค่ 10) สูงสุด 6 ครั้งแบบ backoff
- Map ตั้ง `ToleratedFailurePercentage: 100`: batch หนึ่งพังไม่หยุด batch อื่น ส่งอีเมลแจ้งทุกครั้ง แต่ execution รวมยังจบ Succeeded ให้ดู batch ที่พังจากอีเมลหรือหน้า Map run

## รันมือ

ปกติไม่ต้องรันมือ ชั่วโมงที่ข้อมูลมาช้าจะถูกหยิบเองจาก `raw/_pending/iot/` ใช้เมื่ออยากทำชั่วโมงใดชั่วโมงหนึ่งใหม่ (bash):

```bash
SM=$(terraform -chdir=cloud/infra output -raw pipeline_state_machine_arn)
# ชั่วโมงที่ระบุ (ข้าม PlanBatches ไปใช้รายการนี้)
aws stepfunctions start-execution --state-machine-arn "$SM" \
  --input '{"mode":"normal","batch_ids":["IOTW-A001__2026-11-16__08"]}'
# ทำใหม่แม้ publish แล้ว
aws stepfunctions start-execution --state-machine-arn "$SM" \
  --input '{"mode":"force","batch_ids":["IOTW-A001__2026-11-16__08"]}'
```
