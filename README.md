# ระบบดิจิทัลทวินสิ่งแวดล้อมที่ขับเคลื่อนด้วย IoT สำหรับการติดตามเสียงและภูมิอากาศจุลภาคเชิงพื้นที่และเวลาในวิทยาเขตอัจฉริยะ

**An IoT-Enabled Environmental Digital Twin for Spatio-Temporal Noise and Microclimate Monitoring in a Smart Campus**

โครงงานพิเศษ 2 (คพ.403) รหัสโครงงาน `68-2_41_ppr-s2` โดย นายศุภวิชญ์ หงอสกุล และ นายชญานนท์ ปูรณะปุระ
อาจารย์ที่ปรึกษา ผศ. ดร. ประภาพร รัตนธํารง และ ผศ. ดร. วนิดา พฤทธิวิทยา (ที่ปรึกษาร่วม)

ระบบเดินเก็บข้อมูลสิ่งแวดล้อมเมือง (เสียง, อุณหภูมิ, ความชื้น, แสง, GPS) ด้วยอุปกรณ์ ESP32 แล้วนำไปรวมกับข้อมูลดาวเทียม Landsat (LST, NDVI, NDBI) และความหนาแน่นสิ่งปลูกสร้าง บนกริดกลาง 90 m เพื่อวิเคราะห์ว่าปัจจัยใดทำให้พื้นที่ร้อน แสดงผลเป็น layer บนแผนที่ แดชบอร์ดสถิติ และค่าสดจากอุปกรณ์ (พื้นที่ศึกษา: เขตหลักสี่ กรุงเทพฯ)

| ส่วน | ไฟล์ |
|---|---|
| เล่มรายงานฉบับสมบูรณ์ + บทคัดย่อไทย/อังกฤษ | [`final_reports/`](final_reports/) |
| ลิงก์วิดีโอสาธิตการติดตั้งและใช้งาน | [`demo/69-1_CS403_68-2_41_ppr-s2_demo_link.txt`](demo/69-1_CS403_68-2_41_ppr-s2_demo_link.txt) |
| คู่มือ deploy แบบละเอียดทุกขั้น | [`docs/deploy.md`](docs/deploy.md) |
| คู่มือ firmware แบบละเอียด | [`iot/firmware/README.md`](iot/firmware/README.md) |
| สารบัญเอกสารทั้งหมด | [`docs/README.md`](docs/README.md) |

---

## 1. ภาพรวมระบบ

[![สถาปัตยกรรมระบบบน AWS](docs/images/system-architecture.png)](docs/images/system-architecture.svg)

*คลิกที่ภาพเพื่อเปิดไฟล์ SVG ขยายได้ไม่แตก*

- **อุปกรณ์ (ESP32):** ส่ง CSV ผ่าน EC2 Relay → API Gateway → Lambda `iot-dt-ingest` ลง S3 `raw/` และส่งค่าสดผ่าน EC2 realtime-hub (WebSocket) ไปที่เว็บ
- **ดาวเทียม:** EventBridge ทุก 1 วัน เรียก Lambda ดึงภาพ Landsat จาก GEE ลง `raw/` แล้ว Step Functions `sat-pipeline` ตรวจ (check → validate → transform → render-layers → verify) หรือแยกไป `quarantine/`
- **IoT:** EventBridge ทุก 1 ชั่วโมง สั่ง Step Functions `iot-pipeline` (plan-batches → check → validate → transform → verify) เขียน `trusted/` และ `curated/` เป็น Parquet
- **รวมข้อมูล:** Step Functions `iot-dt-curated-merge` (ทุกวัน 10:00 และเมื่อดาวเทียม publish) รวม IoT + ดาวเทียมเป็นตาราง `cell_period` บนกริด 90 m
- **ให้บริการ:** Glue Data Catalog + Athena → Lambda `iot-dt-api` → API Gateway → เว็บ (S3)

หลักการออกแบบ:

- **SD card คือแหล่งความจริง:** อุปกรณ์บันทึกทุก 1 วินาทีลง SD ก่อนเสมอ เน็ตหลุดข้อมูลไม่หาย เพราะบอร์ดส่งย้อนหลังตาม cursor เอง ส่วนค่าสด (realtime) ส่งไม่ได้ก็ทิ้ง
- ESP32 ไม่มี RAM พอทำ TLS ระหว่างอัดเสียง จึงส่งแบบ HTTP / `ws://` ไปที่ EC2 แล้ว EC2 ส่งต่อเป็น HTTPS
- ฝั่ง cloud ทั้งหมดอยู่บน AWS region `ap-southeast-2` สร้างด้วย Terraform ใน `cloud/infra/` ด้วยคำสั่งเดียว

---

## 2. โครงสร้าง Directory

```
.
├── README.md                 # ไฟล์นี้: ภาพรวม ติดตั้ง ตั้งค่า และวิธีใช้งาน
├── final_reports/            # เล่มรายงาน PDF + บทคัดย่อภาษาไทย/อังกฤษ (.txt)
├── demo/                     # ไฟล์ข้อความที่มี URL วิดีโอสาธิต
├── docs/
│   ├── deploy.md             # คู่มือ deploy ทั้งระบบแบบละเอียด + แก้ปัญหา
│   ├── data-schema.md        # ความหมายของคอลัมน์และ path บน S3
│   └── images/               # ภาพสถาปัตยกรรมระบบ (PNG + SVG จาก draw.io)
├── iot/
│   ├── firmware/main/        # Arduino sketch ของ ESP32 (main.ino + โมดูลเซนเซอร์, SD, อัป CSV, realtime)
│   ├── hardware/             # ตารางขา + ไฟล์ 3D กล่อง (enclosure/*.stl)
│   └── tools/                # legacy_log.py แปลง log รุ่นเก่าแล้วส่งเข้า ingest
├── cloud/
│   ├── ingest/               # Lambda รับ CSV → S3 raw/ + make_token.py สร้าง token อุปกรณ์
│   ├── relay/                # EC2: รับ HTTP จากบอร์ด ส่งต่อ HTTPS ไป ingest
│   ├── realtime-hub/         # EC2: WebSocket hub รับค่าสดจากบอร์ด กระจายให้เว็บ
│   ├── pipeline/             # Step Functions + Lambda 6 ตัว ตรวจ/แปลง CSV เป็น Parquet รายชั่วโมง
│   ├── satellite/            # ดึง Landsat + ข้อมูลอาคารจาก GEE แล้วทำกริด 90 m + PNG layer
│   ├── analytics/            # รวม IoT + ดาวเทียมเป็นตาราง cell_period แล้วคำนวณสถิติ S1–S8
│   ├── api/                  # API ให้เว็บ (Athena + S3) + openapi.yaml
│   └── infra/                # Terraform (main.tf + modules/) + deploy.py / post_apply.py / healthcheck.sh
└── web/                      # เว็บ Vite + TypeScript + MapLibre + ECharts
    ├── src/                  # map/ (แผนที่ layer), stats/ (แดชบอร์ด), iot/ (ค่าสด + ย้อนหลัง)
    ├── public/config.json    # URL ของ API/hub (deploy เขียนให้เอง)
    └── scripts/              # convert_buildings.py แปลงข้อมูลอาคารเป็น GeoJSON
```

แต่ละโฟลเดอร์ใน `cloud/` และ `web/` มี `README.md` ของตัวเองอธิบายรายละเอียดและวิธีรันเทสต์

---

## 3. ซอฟต์แวร์และอุปกรณ์ที่ต้องมี

### 3.1 สำหรับติดตั้งฝั่ง cloud และเว็บ

| ซอฟต์แวร์ | เวอร์ชัน | ใช้ทำอะไร | ตรวจว่ามีแล้ว |
|---|---|---|---|
| git | ล่าสุด | clone repo | `git --version` |
| Python + pip | 3.12 | `deploy.py`, `post_apply.py`, สร้าง token, build layer | `python --version` |
| Node.js (มี npm) | 20 ขึ้นไป | build เว็บ | `npm --version` |
| Terraform (หรือ OpenTofu) | 1.6 ขึ้นไป | สร้าง resource บน AWS | `terraform version` |
| AWS CLI | v2 | ตั้ง credentials, สร้าง bucket, ตรวจผล | `aws --version` |
| Git Bash (Windows, ไม่บังคับ) | — | รัน `healthcheck.sh` | `bash --version` |
| บัญชี AWS | — | สิทธิ์ `AdministratorAccess` ใช้ region `ap-southeast-2` | `aws sts get-caller-identity` |

ติดตั้งบน Windows (PowerShell) แล้วปิดเปิด terminal ใหม่:

```powershell
winget install --id Git.Git -e
winget install --id Python.Python.3.12 -e
winget install --id OpenJS.NodeJS.LTS -e
winget install --id Hashicorp.Terraform -e
winget install --id Amazon.AWSCLI -e
```

### 3.2 สำหรับอุปกรณ์ IoT

| รายการ | รายละเอียด |
|---|---|
| Arduino IDE | 2.x + Boards Manager **esp32 by Espressif 3.x** |
| Library (Library Manager) | `U8g2` 2.36.19, `RTClib` 2.1.4, `Adafruit BusIO` 1.17.4, `BH1750` 1.3.0, `TinyGPSPlus` 1.0.3 |
| บอร์ด | ESP32 Dev Module (ไม่มี PSRAM) + micro SD card |
| เซนเซอร์ | ไมค์ INMP441 (I2S), DHT22, BH1750FVI (GY-302), GPS NEO-8M, RTC DS3231, จอ OLED SH1106 |

ต่อขาตามตารางนี้ (ที่มา: [`iot/hardware/README.md`](iot/hardware/README.md)) ไฟล์ 3D ของกล่องอยู่ที่ `iot/hardware/enclosure/`

| อุปกรณ์ | ขา ESP32 |
|---|---|
| ไมค์ INMP441 (I2S) | SD 33 / WS 25 / SCK 26 |
| SD card (SD_MMC 1-bit) | DAT0 2 / CLK 14 / CMD 15 |
| DHT22 | 23 |
| I2C (DS3231, OLED, BH1750 0x23) | SDA 21 / SCL 22 |
| GPS NEO-8M (9600 baud) | RX 16 / TX 17 |

---

## 4. การติดตั้งและตั้งค่า

คำสั่งทุกคำสั่งรันที่ root ของ repo ขั้นตอนเต็มพร้อมคำอธิบายและการแก้ปัญหาอยู่ใน [`docs/deploy.md`](docs/deploy.md)

### 4.1 Clone repo

```
git clone https://github.com/ComSciThammasatU-CSAR/2569-1-cs403-final-submission-68-2_41_ppr-s2.git
cd 2569-1-cs403-final-submission-68-2_41_ppr-s2
```

### 4.2 ตั้งค่า AWS credentials

1. AWS console → **IAM → Users → Create user** แนบ policy `AdministratorAccess` แล้วสร้าง access key แบบ CLI
2. ตั้งค่าในเครื่อง ใส่ access key, secret, region `ap-southeast-2`, output `json`:
   ```
   aws configure
   aws sts get-caller-identity
   ```
   จด account id ไว้ใช้ตั้งชื่อ bucket

### 4.3 สร้าง token ของอุปกรณ์ (1 ครั้งต่อเครื่อง)

```
python cloud/ingest/make_token.py IOTW-A001
```

ได้ 2 ค่า: `token` ใช้ใส่บอร์ด (ข้อ 4.7) และ `tfvars` ใช้ใส่ `device_token_hashes` (ข้อ 4.4) เก็บ token ไว้เอง ห้าม commit

### 4.4 สร้างไฟล์ตั้งค่า `terraform.tfvars`

```powershell
Copy-Item cloud/infra/terraform.tfvars.example cloud/infra/terraform.tfvars
```

แก้ส่วน "1) ต้องแก้" ในไฟล์:

| ตัวแปร | ค่า |
|---|---|
| `bucket_name` | `digitaltwin-lake-<account-id>` (ต้องไม่ซ้ำทั่วโลก) |
| `device_token_hashes` | บรรทัด `tfvars` จากข้อ 4.3 ของทุกเครื่อง |
| `alert_email` | อีเมลรับแจ้งเตือนเมื่อ pipeline ล้มและแจ้งค่าใช้จ่าย |
| `gee_wif` | ค่าเชื่อม Google Earth Engine (ข้อ 4.5) ถ้าไม่ใช้ดาวเทียมให้ใส่ `satellite_enabled = false` แทน |
| `web_cdn_enabled` | `false` สำหรับบัญชี AWS ใหม่ที่ยังสร้าง CloudFront ไม่ได้ (เว็บจะเป็น HTTP) |

### 4.5 ข้อมูลที่ไม่อยู่ใน repo (เตรียมเองถ้าต้องการ)

| ข้อมูล | ทำไมไม่อยู่ใน repo | ถ้าไม่มี |
|---|---|---|
| `web/public/data/buildings.geojson` | แปลงจากข้อมูลอาคารของ กทม. ซึ่งไม่อนุญาตให้เผยแพร่ไฟล์ต้นฉบับ (สร้างด้วย `python web/scripts/convert_buildings.py`) | แผนที่แสดงอาคารตัวอย่างแทน |
| สิทธิ์ Google Earth Engine (`gee_wif`) | ใช้ Workload Identity Federation ของ GCP project ของทีม ต้องให้เจ้าของ project เพิ่ม AWS account ใหม่ ([`cloud/satellite/README.md`](cloud/satellite/README.md)) | ปิดส่วนดาวเทียม ส่วน IoT ยังทำงานได้ปกติ |
| CSV ภาคสนามเก่า (`iot/tools/raw/`, `iot/tools/converted/`) | ไฟล์ข้อมูลขนาดใหญ่ | ระบบเริ่มจากข้อมูลว่าง รอข้อมูลจากอุปกรณ์จริง |

### 4.6 Deploy ทั้งระบบ

```
python cloud/infra/deploy.py --plan     # ดูว่าจะสร้างอะไร (ไม่แก้บัญชี)
python cloud/infra/deploy.py            # build เว็บ + terraform apply (พิมพ์ yes ยืนยัน)
```

ครั้งแรกใช้เวลาประมาณ 5–10 นาที ตอนจบจะพิมพ์ค่าที่ต้องใช้ต่อ:

```
web_url          http://<web-bucket>.s3-website-ap-southeast-2.amazonaws.com
api_url          https://xxxx.execute-api.ap-southeast-2.amazonaws.com
relay_url        http://<eip>:8080/ingest     (ใส่ในบอร์ด INGEST_URL)
hub_device_url   ws://<eip>:8081/device       (ใส่ในบอร์ด WSS_URL)
```

ดูซ้ำได้ด้วย `terraform -chdir=cloud/infra output` จากนั้น:

1. เปิดอีเมลจาก AWS Notifications แล้วกด **Confirm subscription**
2. (ไม่บังคับ) เติมข้อมูลย้อนหลังครั้งแรก: `python cloud/infra/post_apply.py --all` (ดูก่อนด้วย `--dry-run`)
3. ตรวจทั้งระบบใน Git Bash: `bash cloud/infra/healthcheck.sh` ต้องได้ PASS ทุกส่วน (WARN = ยังไม่มีข้อมูล ไม่ใช่ข้อผิดพลาด)

### 4.7 ติดตั้ง firmware ลงอุปกรณ์

1. คัดลอก `iot/firmware/main/secrets.example.h` เป็น `secrets.h` ในโฟลเดอร์เดียวกัน แล้วใส่:
   ```c
   #define WIFI_SSID_1  "<Wi-Fi>"
   #define WIFI_PASS_1  "<รหัส>"
   #define DEVICE_TOKEN "<token จากข้อ 4.3>"
   #define INGEST_URL   "http://<eip>:8080/ingest"   // relay_url
   #define WSS_URL      "ws://<eip>:8081/device"     // hub_device_url
   ```
   ใช้ `relay_url` แบบ HTTP เท่านั้น (บอร์ดทำ TLS ระหว่างอัดเสียงไม่ได้)
2. เปิด `iot/firmware/main/main.ino` ใน Arduino IDE ตั้งเมนู Tools: Board **ESP32 Dev Module**, Partition Scheme **Huge APP (3MB No OTA)** ถ้าขึ้น `Sketch too big`, Erase All Flash **Disabled**, Port = COM ของบอร์ด
3. กด Upload ถ้าค้างที่ `Connecting....` ให้กดปุ่ม BOOT ค้าง (ถ้ายังไม่ได้ ให้ถอด SD card ก่อน)
4. เปิด Serial Monitor ที่ **115200** ต้องเห็นขั้นบูตผ่านครบ และบรรทัด `[STAT]` ทุก 10 วินาที

แก้ค่าโดยไม่ต้องแฟลชใหม่ได้ผ่าน **Setup Mode**: กด EN/RST แล้วปล่อย พอจอขึ้น `Hold BOOT button` ให้กด BOOT ค้าง ~2 วินาที → ต่อ Wi-Fi `IoT-Walking-Setup` รหัส `walking123` → เปิด `http://192.168.4.1` ตั้งเวลา RTC, Device ID, Wi-Fi, URL, ค่าคาลิเบต แล้วกด "บันทึกและรีสตาร์ท"

---

## 5. วิธีใช้งาน

### 5.1 เก็บข้อมูลด้วยอุปกรณ์

1. ใส่ SD card แล้วเปิดเครื่อง อุปกรณ์จะต่อ Wi-Fi เพื่อตั้งเวลา (ถ้ามี) แล้วเริ่มบันทึกทันที
2. ถือเดินในพื้นที่ จอ OLED แสดงเวลา, ระดับเสียง dB SPL + สถานะอัด WAV, Lux, อุณหภูมิ/ความชื้น, พิกัดและจำนวนดาวเทียม GPS (`NoFix` = ยังไม่มีพิกัด)
3. ข้อมูลบันทึกลง SD ทุก 1 วินาที (CSV) และอัดเสียงเป็น WAV ทีละ 60 วินาที แยกโฟลเดอร์ตามวัน/ชั่วโมง
4. เมื่อมีอินเทอร์เน็ต (เช่น hotspot มือถือ) บอร์ดส่งค่าสดไป hub และอัป CSV ทีละ 300 แถวผ่าน relay เอง ถ้าเน็ตหลุดจะส่งย้อนหลังเมื่อกลับมาต่อได้ ดูความคืบหน้าได้ใน Serial (`Backlog`, `OK`, `Code` ในบรรทัด `[STAT]`)
5. ฝั่ง cloud ประมวลผลข้อมูลใหม่ทุกชั่วโมงเอง (Step Functions) ไม่ต้องสั่ง

### 5.2 ใช้งานเว็บ

เปิด `web_url` จากข้อ 4.6 ในเบราว์เซอร์ (ถ้าเป็น S3 website จะเป็น `http://` เบราว์เซอร์ขึ้นว่าไม่ปลอดภัยเป็นปกติ)

| แท็บ | ทำอะไรได้ |
|---|---|
| แผนที่ | เปิด/ปิด layer LST, NDVI, NDBI, ความหนาแน่นสิ่งปลูกสร้าง, อาคาร 3D, กริด 90 m, hot spot; เลือกช่วงเวลา (ฉาก/ฤดู/เดือน); คลิกเซลล์ดูค่าของเซลล์นั้นและอุณหภูมิจาก IoT เทียบ LST; ดูเส้นทางเดินเก็บตามวันจากปฏิทินวันที่มีข้อมูล และตำแหน่งอุปกรณ์ปัจจุบัน |
| สถิติ | สรุปปัจจัยที่สัมพันธ์กับความร้อน (ผล analytics S1–S8) และหน้าเทียบกับงานวิจัย UHI |
| IoT | ค่าสดจากอุปกรณ์ (realtime), กราฟข้อมูลย้อนหลังรายวินาที/รายนาที, ความครอบคลุมรายชั่วโมงและคุณภาพข้อมูล |

### 5.3 เรียก API โดยตรง

```
curl <api_url>/devices                                    # รายชื่ออุปกรณ์
curl "<api_url>/latest?device=IOTW-A001"                  # ค่าล่าสุด
curl "<api_url>/readings?device=IOTW-A001&from=...&to=..." # ข้อมูลย้อนหลัง
curl "<api_url>/layers"                                   # layer ดาวเทียมที่มี
```

รายการ endpoint ทั้งหมด: [`cloud/api/README.md`](cloud/api/README.md) และ [`cloud/api/openapi.yaml`](cloud/api/openapi.yaml) (บน PowerShell ใช้ `curl.exe`)

### 5.4 รันเว็บและเทสต์ในเครื่อง (สำหรับนักพัฒนา)

```
cd web
npm ci
npm run dev          # http://localhost:5173 (ใส่ api_url ใน web/public/config.json เพื่อดึงข้อมูลจริง)
```

```
pip install -r cloud/pipeline/requirements-dev.txt -r cloud/api/requirements-dev.txt -r cloud/ingest/requirements-dev.txt -r cloud/relay/requirements-dev.txt
python -m pytest -q cloud/pipeline/tests cloud/ingest/tests cloud/api/tests cloud/relay/tests
```

เทสต์ไม่แตะ AWS จริง (ใช้ moto / ตัวปลอม)

### 5.5 อัปเดตและลบระบบ

| ต้องการ | คำสั่ง |
|---|---|
| deploy ซ้ำหลังแก้โค้ด | `python cloud/infra/deploy.py` |
| แก้แค่ infra | `python cloud/infra/deploy.py --skip-web` |
| ลบทุก resource (ยกเว้น bucket data lake) | `terraform -chdir=cloud/infra destroy` |

---

## 6. ข้อจำกัด

- ไฟล์เสียง WAV เก็บไว้บน SD card เท่านั้น ยังไม่ได้อัปขึ้น cloud
- firmware รองรับเฉพาะแบบเดินเก็บ ยังไม่มีโหมดตั้งประจำจุด (station)
- ส่วนดาวเทียมต้องใช้สิทธิ์ Google Earth Engine ของทีม (ข้อ 4.5)
- บัญชี AWS ใหม่อาจสร้าง CloudFront ไม่ได้จนกว่า AWS ยืนยันบัญชี ระหว่างนั้นเว็บเป็น HTTP (ดู [`docs/deploy.md`](docs/deploy.md) ขั้น 11)
- ห้าม commit ความลับ: `secrets.h`, `.env`, `*.pem`, `terraform.tfvars`, `terraform.tfstate*`, token ของอุปกรณ์ (กันไว้ใน `.gitignore` แล้ว)
