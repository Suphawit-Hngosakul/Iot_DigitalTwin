# cloud/infra

Terraform/OpenTofu ของทุกอย่างใน `cloud/` (D10) ใช้ AWS account ของตัวเอง region `ap-southeast-2` เท่านั้น (D27) ทุกบริการมี IAM role ของตัวเอง (module `iam`)

> **จะ deploy ดู [`docs/deploy.md`](../../docs/deploy.md)** ไฟล์นี้เป็นเอกสารอ้างอิงของโฟลเดอร์ infra เท่านั้น

ห้าม commit `terraform.tfvars`, `terraform.tfstate*` และ `*.pem` (gitignore ไว้แล้ว)

## ไฟล์ในโฟลเดอร์นี้

| ไฟล์ | ใช้ทำอะไร |
|---|---|
| `deploy.py` | build เว็บ → `terraform init` → `apply` → พิมพ์ URL (Windows ใช้ได้ ไม่ต้องมี bash) |
| `post_apply.py` | เติมข้อมูลย้อนหลังหลัง deploy ครั้งแรก: `iot`, `satellite`, `merge` หรือ `--all` |
| `healthcheck.sh` | ตรวจทั้งระบบ PASS/WARN/FAIL (bash: ใช้ Git Bash หรือ CloudShell) |
| `setup-cloudshell.sh` | เตรียม CloudShell: ติดตั้ง Terraform + ตั้ง `TF_DATA_DIR` |
| `main.tf`, `variables.tf`, `outputs.tf`, `budget.tf` | root module |
| `terraform.tfvars.example` | ตัวอย่างค่าตั้ง คัดลอกเป็น `terraform.tfvars` |
| `modules/` | module ละบริการ (ตารางด้านล่าง) |

## module

| module | สเปค | สร้างอะไร | เปิด/ปิด |
|---|---|---|---|
| `storage` | 01 | S3 data lake (block public, SSE-S3, BucketOwnerEnforced) + lifecycle `athena-results/` 7 วัน สร้าง bucket ด้วย `ensure_bucket.py` | — |
| `iam` | 00 | role ต่อบริการ `iot-dt-<service>-lambda` + `iot-dt-sfn` (Step Functions) + `iot-dt-trigger` (EventBridge/Scheduler) | — |
| `ingest` | 20 | Lambda `iot-dt-ingest` + HTTP API `POST /ingest` | — |
| `relay` | 10, 22 | EC2 t3.micro + Elastic IP: relay HTTP :8080 (`cloud/relay/`) + realtime hub `ws://` :8081 (`cloud/realtime-hub/`) ไม่เปิด port 22 เข้าผ่าน SSM | `relay_enabled`, `hub_enabled` |
| `pipeline` | 30 | Lambda 6 ตัว `iot-dt-iot-*` + Step Functions `iot-dt-iot-pipeline` + Scheduler ทุกชั่วโมงนาทีที่ 5 + SNS `iot-dt-iot-pipeline-alerts` | `pipeline_schedule_enabled` |
| `catalog` | 40 | Glue database `iot_walking` (partition projection) + Athena workgroup `iot_walking` + saved queries | — |
| `api` | 40 | Lambda `iot-dt-api` + HTTP API `iot-dt-api` (`cloud/api/`) | — |
| `satellite` | 50 | layer `iot-dt-gee` + Lambda `iot-dt-satellite-test`, `iot-dt-satellite-ingest` (timeout 900 s) + EventBridge รายวัน 09:00 น. | `satellite_enabled`, `satellite_ingest_schedule` |
| `satellite_pipeline` | 32, 51 | Lambda 6 ตัว `iot-dt-sat-*` + Step Functions `iot-dt-sat-pipeline` + rule `iot-dt-sat-complete` (S3 `_COMPLETE`) | `satellite_pipeline_enabled`, `satellite_pipeline_trigger_enabled` |
| `curated_merge` | 60 §2.1 | Lambda 4 ตัว `iot-dt-curated-*` + Step Functions `iot-dt-curated-merge` + rule `iot-dt-curated-published` + Scheduler รายวัน 10:00 น. → ตาราง Iceberg `cell_period` | `curated_merge_enabled`, `curated_merge_trigger_enabled`, `curated_merge_daily_schedule` |
| `analytics` | 60 §3 | Lambda `iot-dt-analytics-*` + Step Functions `iot-dt-analytics` + rule `iot-dt-analytics-merge-published` + Scheduler อาทิตย์ 11:00 น. (`cloud/analytics/`) | `analytics_enabled`, `analytics_trigger_enabled`, `analytics_weekly_schedule` |
| `web` | 70 | bucket ของเว็บ + `config.json` (Terraform เขียนเอง) + CloudFront (HTTPS, `wss://…/live`) หรือ S3 static website (HTTP) | `web_cdn_enabled` |

เวลาทั้งหมดในตารางเป็นเวลาไทย ทุกส่วนเปิดเป็นค่าเริ่มต้น ถ้าปิดชั้นดาวเทียม ให้ปิดชั้นที่ต่อจากมันด้วย: `satellite` → `satellite_pipeline` → `curated_merge` → `analytics` ปิดแล้ว deploy จะลบ resource ของชั้นนั้น แต่ข้อมูลใน bucket ยังอยู่

`satellite_pipeline` เปิด S3 → EventBridge ของ bucket ด้วย `aws_s3_bucket_notification` ซึ่ง **ทับ notification อื่นที่ตั้งเองบน bucket นี้**

## ตัวแปรที่ใช้บ่อย (`terraform.tfvars`)

| ตัวแปร | default | ความหมาย |
|---|---|---|
| `bucket_name` | (ต้องใส่) | ชื่อ bucket data lake |
| `device_token_hashes` | (ต้องใส่) | `{"<sha256 ของ token>" = "<device_id>"}` จาก `cloud/ingest/make_token.py` |
| `alert_email` | `""` | อีเมลรับแจ้งเตือน pipeline + budget |
| `gee_wif` | ของอีก account | provider WIF ของ account นี้ฝั่ง Google |
| `web_cdn_enabled` | `true` | `false` = เว็บเป็น S3 website แบบ HTTP (ใช้ระหว่างรอ AWS ยืนยันบัญชีสำหรับ CloudFront) |
| `python_cmd` | `python` | คำสั่ง Python ที่ `local-exec` ใช้ (`python3` บน Linux/macOS) |
| `budget_limit_usd` / `budget_alert_usd` | `50` / `[10, 25, 50]` | งบรายเดือน `0` = ปิด |
| `catalog_date_start` | `2026-03-01` | วันแรกของ partition projection |
| `athena_bytes_scanned_cutoff` | 1 GiB | เพดานสแกนต่อ query |
| `api_allowed_origins` | `["*"]` | CORS ของ API |
| `pandas_layer_version` / `pandas_layer_arn` | `31` / `""` | layer AWS SDK for pandas (pyarrow) |
| `gee_layer_zip` | `""` | ใช้ zip layer สำเร็จรูปแทนการ build เอง |

ตัวแปรทั้งหมดดู `variables.tf`

## outputs

ดูด้วย `terraform -chdir=cloud/infra output` (หรือ `terraform output` ใน `cloud/infra`)

| output | ใช้ทำอะไร |
|---|---|
| `web_url` | เปิดเว็บ |
| `api_url` | API ของเว็บ |
| `relay_url` | `INGEST_URL` ของบอร์ด (`http://<eip>:8080/ingest`) |
| `hub_device_url` / `hub_live_url` | `WSS_URL` ของบอร์ด / URL ค่าสดให้เว็บ |
| `web_hub_live_url` | URL ค่าสดที่เขียนลง `config.json` จริง (`wss://` เมื่อมี CloudFront) |
| `ingest_url` | Lambda ingest แบบ HTTPS (บอร์ดใช้ไม่ได้ ใช้กับ `post_apply.py` / curl) |
| `relay_instance_id` | `aws ssm start-session --target <id>` |
| `bucket`, `web_bucket`, `web_distribution_id` | ชื่อ bucket / CloudFront |
| `pipeline_state_machine_arn`, `satellite_pipeline_state_machine_arn`, `curated_merge_state_machine_arn`, `analytics_state_machine_arn` | สั่งรันมือ |
| `satellite_ingest_function_name`, `satellite_function_name`, `satellite_wif_role` | ดาวเทียม / ค่าที่ต้องให้สิทธิ์ฝั่ง Google |
| `athena_database`, `athena_workgroup`, `athena_output`, `catalog_device_ids` | Athena |

### bucket ของ data lake

module `storage` สร้าง bucket ด้วย AWS CLI ผ่าน `terraform_data` + `local-exec` (สคริปต์ `modules/storage/ensure_bucket.py` ต้องมี `aws` และ `python_cmd` ในเครื่องที่รัน ไม่ต้องมี bash) สืบมาจากสมัย Learner Lab ที่ SCP ห้าม `s3:GetBucketObjectLockConfiguration` ซึ่ง resource `aws_s3_bucket` อ่านทุกครั้ง ใช้กับบัญชีใดก็ได้ ถ้ามี bucket อยู่แล้วจะข้ามไป Terraform ตั้งค่าเฉพาะ public access block / ownership / encryption / lifecycle / notification และ `terraform destroy` **ไม่ลบ** bucket กับข้อมูลข้างใน

### ย้ายไป bucket ใหม่

S3 เปลี่ยนชื่อ bucket ไม่ได้ ต้องสร้างใหม่แล้ว copy ข้อมูลไป โค้ดอ้างชื่อผ่าน `bucket_name` ตัวเดียว (Lambda env `DATA_BUCKET`, Glue location, EventBridge rule) ยกเว้นตาราง Iceberg `cell_period` ที่เก็บ path เต็มไว้ใน metadata จึงต้องสร้างใหม่

1. `aws s3 mb s3://<ใหม่> --region ap-southeast-2` แล้วปิด scheduler ชั่วคราว (`pipeline_schedule_enabled = false`, `satellite_ingest_schedule = ""`, `curated_merge_daily_schedule = ""`) แล้ว `python cloud/infra/deploy.py --skip-web`
2. `aws s3 sync s3://<เก่า> s3://<ใหม่> --exclude "athena-results/*" --exclude "curated/cell_period/*"`
3. `aws glue delete-table --database-name iot_walking --name cell_period` (ลบแค่รายการใน Glue ไม่ลบไฟล์ อย่าใช้ `DROP TABLE` ใน Athena เพราะ Iceberg จะลบไฟล์ด้วย)
4. แก้ `bucket_name` ใน `terraform.tfvars` เปิด scheduler คืน แล้ว `python cloud/infra/deploy.py --skip-web`
5. รัน `iot-dt-curated-merge` ด้วย `{"mode": "force"}` เพื่อสร้าง `cell_period` ที่ bucket ใหม่ แล้วรัน `iot-dt-analytics`
6. เช็ก API (`/devices /latest /layers /grid`) และจำนวนแถวใน Athena แล้วค่อยลบ bucket เก่า

บอร์ดและ relay ไม่ต้องแก้ เพราะส่งผ่าน `/ingest` ไม่รู้จักชื่อ bucket marker และ layer ของดาวเทียมเก็บแค่ key จึงไม่ต้องรันใหม่

### pipeline (IoT)

- layer AWS SDK for pandas (pyarrow) ใช้ของสาธารณะใน region อัตโนมัติ (`pandas_layer_version`) ดู version ที่มีได้ที่ https://aws-sdk-pandas.readthedocs.io/en/stable/layers.html
- ใส่ `alert_email` แล้วกดยืนยันในอีเมลจาก AWS หนึ่งครั้ง ไม่งั้นจะไม่ได้รับแจ้งเตือน
- ปิดรอบอัตโนมัติด้วย `pipeline_schedule_enabled = false` (รันมือได้ ดู [`cloud/pipeline/README.md`](../pipeline/README.md))
- Step Functions ใช้ role `iot-dt-sfn` และ Scheduler/EventBridge ใช้ `iot-dt-trigger` (module `iam`)
- IoT ที่มาช้ากี่วันก็ถูกทำ: ingest เขียน `raw/_pending/iot/<batch_id>` แล้ว `plan_batches` หยิบทุก batch ที่ค้าง (lookback 6 ชม. เป็นตาข่าย)

### catalog (Glue + Athena)

- ใช้ partition projection ไม่ต้องรัน crawler / `MSCK REPAIR TABLE` ไฟล์ใหม่ query ได้ทันที
- `device_id` อ่านจาก `cloud/pipeline/common/devices.csv` → เพิ่มเครื่อง/station แล้วต้อง deploy ใหม่ (ดู `terraform output catalog_device_ids`)
- `date` = วันที่เวลาไทย `yyyy-MM-dd` ตั้งแต่ `catalog_date_start` ถึงพรุ่งนี้, `hour` (เฉพาะ raw) = `00`–`23` เป็น string
- แถวที่ไม่มีเวลา (`date=unknown/hour=unknown`) อยู่ในตาราง `raw_csv_unknown` (partition แค่ `device_id`) ใช้นับ/ดีบัก RTC; ตาราง IoT (trusted/curated) มีเฉพาะแถวที่เวลาถูกต้อง
- คอลัมน์ `Device_ID` ใน CSV ชื่อ `csv_device_id` ในตาราง raw (ชื่อซ้ำกับ partition `device_id` ไม่ได้) และชื่อคอลัมน์ทุกตัวเป็นตัวเล็ก
- ใน Athena console เลือก workgroup `iot_walking` ก่อน (ผลไป `s3://<bucket>/athena-results/` ลบหลัง 7 วัน) ตัวอย่าง query อยู่ใน Saved queries และ `modules/catalog/queries/`
- ทุก query ควรมี `WHERE device_id = ... AND date = ...` ถ้าสแกนเกิน `athena_bytes_scanned_cutoff` (default 1 GiB) Athena จะยกเลิก
- query ที่ไม่มีเงื่อนไข `date` ทำให้ Athena list S3 ทุก partition ที่ projection สร้าง (เครื่อง × วัน × 24 ชม. สำหรับ `raw_csv`) จะช้ามากแม้ข้อมูลน้อย จึงตั้ง `catalog_date_start` ใกล้วันที่มีข้อมูลจริง (default 2026-03-01 = วันแรกของ log รุ่นเก่าของ IOTW-A001 ที่ import เข้ามา) และควรใส่ `date` ทุกครั้ง
- `satellite_grid` (#31) อ่าน `trusted/satellite_grid/period_type=<scene|season>/year=<YYYY>/` ที่ WriteTrusted เขียน (1 ไฟล์ต่อ batch) partition `period_type` (string) + `year` (int, ช่วง `satellite_year_range` ใน module default `2013,2035`) ควรใส่ `WHERE period_type = ... AND year = ...` ทุกครั้ง ตัวอย่างคือ saved query `satellite-grid-per-batch`

### api

- URL ดูจาก `terraform output api_url` ส่วนวิธีเรียก/ทดสอบดู [`cloud/api/README.md`](../api/README.md)
- CORS default `["*"]` ถ้าจะล็อกเป็นโดเมนเว็บ ใส่ `api_allowed_origins` ใน `terraform.tfvars` (เพิ่ม `http://localhost:5173` ไว้ด้วยถ้ายังพัฒนาเว็บในเครื่อง)
- Lambda เรียก Athena / Glue / S3 ด้วย role `iot-dt-api-lambda` ถ้าได้ 502 ให้ดู log `/aws/lambda/iot-dt-api`

ทดสอบ catalog หลัง deploy (bash / CloudShell):

```bash
QID=$(aws athena start-query-execution --work-group iot_walking \
  --query-execution-context Database=iot_walking \
  --query-string "SELECT count(*), min(minute_local), max(minute_local) FROM readings_1min WHERE device_id='IOTW-A001' AND date='2026-11-16'" \
  --query QueryExecutionId --output text)
sleep 3
aws athena get-query-execution --query-execution-id $QID \
  --query 'QueryExecution.[Status.State,Statistics.TotalExecutionTimeInMillis,Statistics.DataScannedInBytes]'
aws athena get-query-results --query-execution-id $QID --output table
```

### curated_merge (#32)

- ตาราง `cell_period` สร้างโดย Lambda ด้วย `CREATE TABLE IF NOT EXISTS` (Iceberg ต้องสร้างผ่าน Athena DDL ไม่ใช่ Terraform) จึงไม่อยู่ใน `terraform state`; ลบตารางต้อง `DROP TABLE` ใน Athena แล้วลบ `curated/cell_period/` กับ `curated/_success/merge/` เอง
- รันมือ: `{}` = merge ทุก period ที่ stale, `{"periods": ["scene_2024-03-17"], "mode": "force"}` = บังคับ period นั้น
- ดู [`cloud/analytics/curated_merge/README.md`](../analytics/curated_merge/README.md)