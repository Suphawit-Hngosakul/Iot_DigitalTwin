# cloud/

ทุกอย่างบน AWS account ของตัวเอง region `ap-southeast-2` แต่ละบริการมี IAM role ของตัวเอง (module `iam`, D27)
deploy ทั้งหมดด้วย `python cloud/infra/deploy.py` ดูขั้นตอนเต็มที่ [`docs/deploy.md`](../docs/deploy.md)

| โฟลเดอร์ | ทำอะไร | รันบน |
|---|---|---|
| [`ingest/`](ingest/README.md) | รับ CSV จากอุปกรณ์ → S3 `raw/csv/` | API Gateway + Lambda |
| [`relay/`](relay/README.md) | รับ HTTP จากบอร์ด ส่งต่อ HTTPS ไป ingest | EC2 (systemd) |
| [`realtime-hub/`](realtime-hub/README.md) | WebSocket hub รับค่าสดจากบอร์ด กระจายให้เว็บ | EC2 ตัวเดียวกับ relay (D22) |
| [`pipeline/`](pipeline/README.md) | ตรวจ + แปลง CSV รายชั่วโมงเป็น Parquet (Lambda 6 ตัว) | Step Functions + Scheduler |
| [`satellite/`](satellite/README.md) | ดึง Landsat + ข้อมูลอาคารจาก GEE แล้ว pipeline → กริด 90 m + PNG layer | Lambda (zip + layer) + Step Functions |
| [`analytics/`](analytics/README.md) | รวม IoT + ดาวเทียมเป็น `cell_period` แล้วคำนวณสถิติ S1–S8 | Lambda + Step Functions |
| [`api/`](api/README.md) | API ให้เว็บ (Athena + S3) | API Gateway + Lambda |
| [`presign/`](presign/README.md) | ลิงก์อัป WAV (ยังไม่ได้ทำ) | — |
| [`infra/`](infra/README.md) | Terraform + สคริปต์ deploy | เครื่องที่ deploy |

## รันเทสต์ทั้งหมดในเครื่อง

ไม่แตะ AWS จริง (ใช้ moto / ตัวปลอม):

```
pip install -r cloud/pipeline/requirements-dev.txt -r cloud/api/requirements-dev.txt -r cloud/ingest/requirements-dev.txt -r cloud/relay/requirements-dev.txt
python -m pytest -q cloud/pipeline/tests cloud/ingest/tests cloud/api/tests cloud/relay/tests
```

แต่ละโฟลเดอร์มีวิธีรันเทสต์ของตัวเองใน README
