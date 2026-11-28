# cloud/satellite/pipeline — satellite pipeline (#30, #31, spec 51)

Step Functions `iot-dt-sat-pipeline` (1 execution = 1 batch) อ่าน batch ที่ `satellite_ingest` เขียนไว้ใน `raw/satellite/` แล้วแปลงเป็นค่าต่อเซลล์ 90 m + layer ของแผนที่ แบ่ง zone ตาม D23 (raw → trusted → curated + quarantine)

```
raw/satellite/<batch>/_COMPLETE  ──(S3 → EventBridge rule iot-dt-sat-complete)──►
CheckBatch ─► AlreadyProcessed? ─► ValidateBatch ─► IsValid? ─► WriteTrusted ─► RenderLayers ─► VerifyBatch ─► Published
                 │ NO_DATA / ALREADY_PROCESSED → Succeed        │ FAIL → QuarantineBatch → Succeed
                 └ error ที่ไหนก็ได้ → NotifyFailure (SNS iot-dt-iot-pipeline-alerts) → PipelineFailed
```

batch_id = ชื่อโฟลเดอร์: `scene_<YYYY-MM-DD>`, `season_<YYYY>_03-05` และ `static_buildings` (โฟลเดอร์ `static=buildings/`)

| state | Lambda | ทำอะไร |
|---|---|---|
| CheckBatch | `iot-dt-sat-check-batch` | สร้าง manifest (key, etag, size) + hash; `NO_DATA` ถ้าไม่มี `_COMPLETE` หรือวันที่อยู่ใน `skipped/`; `ALREADY_PROCESSED` ถ้า hash ตรงกับใน `curated/_success/` |
| ValidateBatch | `iot-dt-sat-validate-batch` | ตรวจด้วย contract (`cloud/pipeline/contracts/satellite_scene\|satellite_season\|buildings.yaml`) เขียน `validation/<source>/<batch>/report.json` แถวเสีย → `quarantine/rows/` key ซ้ำ → `quarantine/duplicate/` |
| QuarantineBatch | `iot-dt-sat-quarantine-batch` | batch ที่ไม่ผ่านกฎระดับ BLOCK: คัดลอกไฟล์ raw + `reason.json` → `quarantine/batch/<source>/<batch>/` |
| WriteTrusted | `iot-dt-sat-write-trusted` | พิกเซล 30 m → เซลล์ 90 m (3×3 ไม่ resample, D11) → `trusted/satellite_grid/period_type=<t>/year=<y>/<period>.parquet` / `trusted/buildings_grid/year=<y>/buildings_<y>.parquet` |
| RenderLayers | `iot-dt-sat-render-layers` | PNG + JSON (มุมภาพสำหรับ image source ของ MapLibre + legend) → `curated/satellite/layers/<batch>/{lst,ndvi,ndbi}` / `layers/static/building_density` (สเกลสีคงที่ ทุกฉากเทียบกันได้) |
| VerifyBatch | `iot-dt-sat-verify-batch` | raw ไม่เปลี่ยน, จำนวนแถวรวมกันได้, แถว parquet = จำนวนเซลล์ใน AOI, LST เฉลี่ยของเซลล์เทียบพิกเซลต่างไม่เกิน 0.5 °C, ไฟล์ layer ครบ → เขียน `curated/_success/<source>/<batch>.json` |

ทุกขั้นอ่าน raw และรัน contract ใหม่เอง ไม่ส่งแถวผ่าน Step Functions (จำกัด 256 KB) ผลจึงเหมือนเดิมทุกครั้ง

ไม่อ่าน `bands.tif` เลย และไม่มี output ไหนส่งเส้นขอบเขต AOI ออกไป (D17)

## Deploy

เปิดเป็นค่าเริ่มต้น (`satellite_pipeline_enabled = true`) deploy พร้อมทั้งระบบตาม [`docs/deploy.md`](../../../docs/deploy.md) ถ้าอยากให้รันมืออย่างเดียว ใส่ `satellite_pipeline_trigger_enabled = false` ใน `terraform.tfvars`

Terraform แปลง `contracts/*.yaml` เป็น JSON ตอน zip (runtime ของ Lambda ไม่มี PyYAML) `write_trusted` กับ `verify_batch` ใช้ pandas layer (pyarrow)

## รันมือ / backfill

```bash
SM=$(terraform -chdir=cloud/infra output -raw satellite_pipeline_state_machine_arn)
aws stepfunctions start-execution --state-machine-arn "$SM" \
  --input '{"batch_id": "scene_2024-04-12", "mode": "normal"}'
# "mode": "force" = ทำใหม่แม้ manifest ไม่เปลี่ยน
```

backfill ทั้งชุดใช้ `python cloud/infra/post_apply.py satellite` (ingest ทีละเดือน แล้ว pipeline เริ่มเองต่อ batch จาก `_COMPLETE`)

## เทสต์

```bash
pip install -r cloud/satellite/pipeline/requirements-dev.txt
python -m pytest -q cloud/pipeline/tests cloud/satellite/pipeline/tests   # ใช้ moto ไม่แตะ AWS จริง
```
