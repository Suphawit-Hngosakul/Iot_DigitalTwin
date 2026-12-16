# คู่มือ deploy ทั้งระบบ (ตั้งแต่บัญชี AWS ว่างจนเว็บเปิดได้)

คู่มือนี้คือขั้นตอนเดียวที่ใช้ deploy ทั้งระบบ ทั้ง IoT, ดาวเทียม, analytics และเว็บ ใช้ได้ทั้งบัญชีใหม่และการ deploy ซ้ำ
ทำตามลำดับทีละขั้น คำสั่งทุกคำสั่งรันที่ **root ของ repo** (โฟลเดอร์ `Iot_DigitalTwin/`) ยกเว้นที่บอกไว้

สรุปสั้นที่สุด (ถ้าเคยทำแล้ว):

```
python cloud/infra/deploy.py           # build เว็บ + terraform apply
python cloud/infra/post_apply.py --all # เติมข้อมูลย้อนหลัง (ครั้งแรกเท่านั้น)
```

---

## ภาพรวม: deploy แล้วได้อะไร

| ส่วน | ได้อะไรบน AWS |
|---|---|
| IoT | S3 data lake, Lambda ingest + HTTP API, EC2 relay (HTTP :8080) + realtime hub (`ws://` :8081), Step Functions pipeline รายชั่วโมง |
| Serving | Glue Catalog + Athena, Lambda API ให้เว็บ |
| ดาวเทียม | Lambda ดึง Landsat จาก GEE ทุกวัน, Step Functions ตรวจ batch → กริด 90 m + PNG layer |
| Analytics | Step Functions curated-merge (ตาราง Iceberg `cell_period`) + analytics S1–S8 |
| เว็บ | S3 bucket ของเว็บ (S3 static website แบบ HTTP หรือ CloudFront แบบ HTTPS) |
| แจ้งเตือน | SNS อีเมลเมื่อ pipeline ล้ม + AWS Budget |

ทุกอย่างเปิดเป็นค่าเริ่มต้น ปิดทีละส่วนได้ใน `terraform.tfvars` (ดู [`cloud/infra/README.md`](../cloud/infra/README.md))

> **region ใช้ได้แค่ `ap-southeast-2`** บัญชี AWS แบบ Projects (Free plan) มี SCP ที่เปิดแค่ region ที่เลือกตอนสมัคร region อื่นจะได้ `explicit deny in a service control policy` ทุกบริการ

---

## ขั้น 1: เตรียมเครื่อง

| โปรแกรม | ใช้ทำอะไร | เช็กว่ามีแล้ว |
|---|---|---|
| Terraform ≥ 1.6 (หรือ OpenTofu) | สร้างทุก resource | `terraform version` |
| AWS CLI v2 | สร้าง bucket, สั่งงาน, ตรวจผล | `aws --version` |
| Python 3.12 + pip | `deploy.py`, `post_apply.py`, สร้าง bucket, สร้าง token, build GEE layer | `python --version` |
| Node.js 20+ (มี npm) | build เว็บ | `npm --version` |
| git | clone repo | `git --version` |
| Git Bash (Windows เท่านั้น ไม่บังคับ) | รัน `healthcheck.sh` ในขั้น 10 | `bash --version` |

ติดตั้งบน Windows (PowerShell):

```powershell
winget install --id Hashicorp.Terraform -e
winget install --id Amazon.AWSCLI -e
winget install --id Python.Python.3.12 -e
winget install --id OpenJS.NodeJS.LTS -e
winget install --id Git.Git -e
```

ติดตั้งเสร็จแล้ว **ปิดแล้วเปิด terminal ใหม่** เพื่อให้ `PATH` อัปเดต

> **cmd กับ PowerShell ใช้คำสั่งบางตัวไม่เหมือนกัน** คู่มือนี้เขียนแยกไว้ให้ทุกจุดที่ต่างกัน ถ้าไม่แน่ใจว่าใช้อะไรอยู่ ดูที่ prompt: PowerShell ขึ้นต้นด้วย `PS C:\...>` ส่วน cmd เป็น `C:\...>`
>
> ถ้าเครื่องมีแค่คำสั่ง `python3` (Linux/macOS) ให้ใส่ `python_cmd = "python3"` ใน `terraform.tfvars` ในขั้น 5

**ใช้ AWS CloudShell แทนเครื่องตัวเองก็ได้** (มี aws, python, git อยู่แล้ว ไม่ต้องตั้ง credentials):

```bash
cd ~                                   # ต้อง clone ใน home เท่านั้น CloudShell ล้าง /tmp ทุก session
git clone https://github.com/ComSciThammasatU-CSAR/2569-1-cs403-final-submission-68-2_41_ppr-s2.git
cd 2569-1-cs403-final-submission-68-2_41_ppr-s2
bash cloud/infra/setup-cloudshell.sh   # ติดตั้ง Terraform ลง ~/bin + ตั้ง TF_DATA_DIR (รันซ้ำได้)
source ~/.bashrc
```

CloudShell มี home แค่ 1 GB จึงต้องเก็บ provider ของ Terraform ไว้ใน `/tmp` (`TF_DATA_DIR`) ไม่งั้น apply แล้วบันทึก state ไม่ได้ และ CloudShell ไม่มี Node.js ให้ build เว็บบนเครื่องตัวเองแล้วรัน `deploy.py --skip-web` บน CloudShell หรือ deploy จากเครื่องตัวเองทั้งหมด

---

## ขั้น 2: ตั้งค่า AWS credentials และ region

1. ใน AWS console ไปที่ **IAM → Users → Create user** (เช่น `view-admin`) แนบ policy `AdministratorAccess`
2. เปิด user นั้น → **Security credentials → Create access key** → เลือก *Command Line Interface (CLI)* เก็บ secret ไว้เอง (ห้าม commit ห้ามส่งในแชต)
3. ตั้งค่าในเครื่อง:
   ```
   aws configure
   ```
   ใส่ access key, secret, region `ap-southeast-2`, output `json`
4. ล็อก region ให้แน่ใจ (กันลืมตอนใช้ profile อื่น):
   ```
   aws configure set region ap-southeast-2
   ```
5. เช็ก:
   ```
   aws sts get-caller-identity          # ต้องเห็น Account ของบัญชีนี้ (จด account id ไว้ใช้ขั้น 5)
   aws configure get region             # ต้องได้ ap-southeast-2
   ```

> อย่ากด "Activate advanced features" ใน AWS Organizations ย้อนกลับไม่ได้ และจะลบ spend limit ของบัญชี

---

## ขั้น 3: เอาโค้ดมา

```
git clone https://github.com/ComSciThammasatU-CSAR/2569-1-cs403-final-submission-68-2_41_ppr-s2.git
cd 2569-1-cs403-final-submission-68-2_41_ppr-s2
```

ถ้ามี repo ในเครื่องอยู่แล้ว แค่ `git pull`

---

## ขั้น 4: สร้าง token ของอุปกรณ์

สร้าง 1 ครั้งต่อ 1 เครื่อง:

```
python cloud/ingest/make_token.py IOTW-A001
python cloud/ingest/make_token.py IOTW-A002
```

ได้ผลแบบนี้:

```
device_id : IOTW-A001
token     : AbC...xyz      # -> secrets.h / .env only
tfvars    : "9f2c...e1" = "IOTW-A001"
```

| บรรทัด | เอาไปใส่ที่ |
|---|---|
| `token` | `secrets.h` ของบอร์ด (ขั้น 8) และใช้ตอนเติมข้อมูล (ขั้น 9) **ห้าม commit ห้ามใส่ใน tfvars** |
| `tfvars` | `device_token_hashes` ใน `terraform.tfvars` (ขั้น 5) |

เก็บ token ไว้ในที่ปลอดภัย ถ้าหายต้องสร้างใหม่ แล้วแก้ทั้ง tfvars และ flash บอร์ดใหม่

---

## ขั้น 5: สร้าง `terraform.tfvars`

คัดลอกไฟล์ตัวอย่าง (ไฟล์นี้ gitignore ไว้แล้ว ห้าม commit):

| shell | คำสั่ง |
|---|---|
| PowerShell | `Copy-Item cloud/infra/terraform.tfvars.example cloud/infra/terraform.tfvars` |
| cmd | `copy cloud\infra\terraform.tfvars.example cloud\infra\terraform.tfvars` |
| bash / CloudShell | `cp cloud/infra/terraform.tfvars.example cloud/infra/terraform.tfvars` |

เปิด `cloud/infra/terraform.tfvars` แล้วแก้ส่วน **"1) ต้องแก้"**:

| ตัวแปร | ใส่อะไร |
|---|---|
| `bucket_name` | `digitaltwin-lake-<account-id>` (ชื่อต้องไม่ซ้ำทั่วโลก ใช้ account id จากขั้น 2) |
| `device_token_hashes` | บรรทัด `tfvars` จากขั้น 4 ของทุกเครื่อง |
| `alert_email` | อีเมลรับแจ้งเตือน pipeline ล้ม + budget |
| `gee_wif` | provider ของ AWS account นี้ฝั่ง Google (ดูขั้น 7.1) ถ้ายังไม่มี ปล่อยไว้ก่อนได้ ส่วนดาวเทียมจะ error จนกว่าจะตั้ง |

ค่าที่บัญชีใหม่มักต้องใส่เพิ่ม:

```hcl
# บัญชียังไม่ผ่านการยืนยันของ CloudFront -> เว็บเป็น S3 website แบบ HTTP ไปก่อน (ดูขั้น 11)
web_cdn_enabled = false

# เครื่องที่มีแค่ python3
# python_cmd = "python3"
```

ส่วนที่เหลือปล่อยตามตัวอย่างได้ (ทุกส่วนเปิดอยู่) layer pandas ใช้ของสาธารณะ `AWSSDKPandas-Python312` อัตโนมัติ ไม่ต้องใส่

---

## ขั้น 6: วางไฟล์อาคาร (ถ้าจะแสดงอาคาร 3D จริง)

วาง `buildings.geojson` ไว้ที่ `web/public/data/buildings.geojson` ก่อน deploy

- ไฟล์นี้ **ไม่อยู่ใน git** (gitignore) ต้องคัดลอกมาเองทุกเครื่องที่ deploy
- สร้างจาก `building.shp` ด้วย `python web/scripts/convert_buildings.py` ห้ามเอา `building.shp` / `bounary.shp` ขึ้นที่ public
- ถ้าไม่มีไฟล์นี้ deploy ได้ปกติ แต่แผนที่จะแสดงอาคารตัวอย่างแทน (`deploy.py` จะขึ้น `note:` เตือน)

---

## ขั้น 7: เตรียมฝั่ง Google Earth Engine (เฉพาะดาวเทียม)

ข้ามได้ถ้ายังไม่ใช้ดาวเทียม (ส่วนอื่นทำงานได้ปกติ) หรือปิดไว้ก่อนด้วย `satellite_enabled = false` ใน tfvars

Lambda ยืนยันตัวกับ GEE ด้วย **Workload Identity Federation (WIF)** ของ GCP project ของทีม ไม่มี key ใน repo ต้องให้เจ้าของ project ทำ:

1. เพิ่ม AWS provider ใน identity pool สำหรับ account id ใหม่ (1 account = 1 provider) แล้วเอา `provider_id` มาใส่ `gee_wif` ใน tfvars:
   ```hcl
   gee_wif = {
     project_number  = "959910184696"
     pool_id         = "6609650251"
     provider_id     = "<provider ของ account นี้>"
     service_account = "service-gee-iot@turnkey-tribute-511903-t6.iam.gserviceaccount.com"
   }
   ```
2. ตั้ง attribute condition ของ provider ให้อนุญาต `arn:aws:sts::<account-id>:assumed-role/iot-dt-satellite-lambda`
3. ให้ role `roles/iam.workloadIdentityUser` กับ principalSet `.../attribute.aws_role/<satellite_wif_role>` บน service account (ชื่อ role คงที่ ตั้งล่วงหน้าก่อน deploy ได้ `deploy.py` จะพิมพ์ค่า `satellite_wif_role` ให้ตอนจบ)

อาการถ้าตั้งไม่ครบ: `invalid_grant: Specified AWS account ID ... not found in the configured identity provider` รายละเอียดดู [`cloud/satellite/README.md`](../cloud/satellite/README.md)

---

## ขั้น 8: Deploy

ดูก่อนว่าจะสร้างอะไร (ไม่แก้อะไรในบัญชี):

```
python cloud/infra/deploy.py --plan
```

แล้ว deploy จริง:

```
python cloud/infra/deploy.py
```

`deploy.py` ทำตามลำดับ: `npm ci` (ถ้ายังไม่มี `web/node_modules`) → `npm run build` → `terraform init` (ถ้ายังไม่เคย) → `terraform apply` (พิมพ์ `yes` เพื่อยืนยัน) → พิมพ์ URL ที่ต้องใช้ต่อ

| ตัวเลือก | ใช้เมื่อ |
|---|---|
| `--yes` | ไม่ต้องถามยืนยัน |
| `--skip-web` | แก้แค่ infra และ `web/dist` มีอยู่แล้ว |
| `--npm-ci` | ติดตั้ง dependency ของเว็บใหม่ |
| `--init` | บังคับ `terraform init` ใหม่ (เช่นเปลี่ยนเวอร์ชัน provider) |

ครั้งแรกใช้เวลาประมาณ 5–10 นาที ตอนจบจะได้ประมาณนี้:

```
== outputs ==
web_url              http://<web-bucket>.s3-website-ap-southeast-2.amazonaws.com
api_url              https://xxxx.execute-api.ap-southeast-2.amazonaws.com
relay_url            http://<eip>:8080/ingest       (ใส่ในบอร์ด INGEST_URL)
hub_device_url       ws://<eip>:8081/device         (ใส่ในบอร์ด WSS_URL)
relay_instance_id    i-0abc...                      (ดู log ผ่าน SSM)
satellite_wif_role   iot-dt-satellite-lambda        (ให้สิทธิ์ฝั่ง Google)
```

ดู output ทีหลังได้เสมอ: `terraform -chdir=cloud/infra output`

สิ่งที่ควรรู้หลัง apply ครั้งแรก:

- **state** อยู่ที่ `cloud/infra/terraform.tfstate` ถ้าไฟล์นี้หาย Terraform จะจำ resource ที่สร้างไปไม่ได้ ควรสำรองไว้ เช่น `aws s3 cp cloud/infra/terraform.tfstate s3://<bucket>/backup/terraform.tfstate`
- **EC2 relay/hub** ติดตั้งตัวเองผ่าน user-data ต้องรอ 2–3 นาทีหลัง apply จบ service ถึงจะขึ้น (เปิดเครื่องใหม่ service ขึ้นเอง Elastic IP คงเดิม)
- **bucket ของ data lake** สร้างด้วย AWS CLI ถ้ามีชื่อนี้อยู่แล้วจะข้าม และ `terraform destroy` จะไม่ลบ bucket นี้

---

## ขั้น 9: งานหลัง deploy ครั้งแรก

### 9.1 ยืนยันอีเมล

เปิดอีเมลจาก *AWS Notifications* แล้วกด **Confirm subscription** ไม่งั้นจะไม่ได้รับแจ้งเตือนเมื่อ pipeline ล้ม (อีเมลของ budget ส่งตรงจาก AWS Budgets ไม่ต้องยืนยัน)

### 9.2 ตั้งค่าบอร์ด

บัญชีใหม่ = Elastic IP ใหม่ ต้องแก้บอร์ดทุกเครื่อง:

1. ใน `iot/firmware/main/secrets.h` (คัดลอกจาก `secrets.example.h`):
   ```c
   #define DEVICE_TOKEN "<token ของเครื่องนี้จากขั้น 4>"
   #define INGEST_URL   "http://<eip>:8080/ingest"   // relay_url
   #define WSS_URL      "ws://<eip>:8081/device"     // hub_device_url
   ```
2. flash ใหม่ (ดู [`iot/firmware/README.md`](../iot/firmware/README.md) ข้อ 1)
3. ถ้าเคยตั้ง URL ในหน้า Setup ของบอร์ด ค่าในหน้า Setup จะ **ทับ** `secrets.h` ต้องแก้ในหน้า Setup ด้วย

ใช้ `relay_url` (HTTP) เท่านั้น ห้ามใช้ `ingest_url` (HTTPS) เพราะบอร์ดไม่มี RAM พอทำ TLS ระหว่างอัดเสียง

### 9.3 เติมข้อมูลย้อนหลัง

บัญชีใหม่ไม่มีข้อมูลเลย `post_apply.py` เติมให้ในคำสั่งเดียว (รันซ้ำได้ ส่วนที่ทำแล้วจะข้าม):

```
python cloud/infra/post_apply.py --all --dry-run     # ดูก่อนว่าจะทำอะไร
python cloud/infra/post_apply.py --all --iot-files iot/tools/raw/tu_20261120/*.csv
```

| ขั้นย่อย | ทำอะไร | ใช้เวลา |
|---|---|---|
| `iot` | ส่ง log เก่าใน `iot/tools/converted/*.csv` (+ ไฟล์จาก `--iot-files`) ผ่าน ingest ทีละ 300 แถว แล้วสั่ง pipeline 1 รอบ | หลักนาที |
| `satellite` | ดึง Landsat ทีละเดือนตั้งแต่ `--since` (default 2025-01-01) + เดือนหน้าร้อนตั้งแต่ `--season-from` (default 2024) + ข้อมูลอาคาร แล้วรอ satellite pipeline จบ | อาจเป็นชั่วโมง |
| `merge` | curated-merge 1 รอบ แล้ว analytics 1 รอบ | หลักนาที |

- ไฟล์ CSV ดิบใน `iot/tools/raw/` และ `iot/tools/converted/` **ไม่อยู่ใน git** ต้องคัดลอกมาเอง
- `*.csv` ใน `--iot-files` สคริปต์ขยายเอง ใช้ได้ทั้ง cmd, PowerShell และ bash
- ระหว่าง `satellite` สคริปต์ปิด trigger ของ curated-merge และ analytics ไว้ แล้วเปิดคืนเสมอตอนจบ (กัน Lambda ชนเพดาน concurrency)
- เลือกทำบางขั้นได้ เช่น `python cloud/infra/post_apply.py satellite merge --since 2025-01-01`

token ของอุปกรณ์: สคริปต์ถามตอนรัน (ไม่แสดงบนจอ) หรือตั้งไว้ก่อน:

| shell | คำสั่ง |
|---|---|
| PowerShell | `$env:IOT_DEVICE_TOKEN = "<token>"` |
| cmd | `set IOT_DEVICE_TOKEN=<token>` (ไม่มีเครื่องหมายคำพูด) |
| bash | `export IOT_DEVICE_TOKEN='<token>'` |

---

## ขั้น 10: ตรวจว่าทุกอย่างทำงาน

### ตรวจทั้งระบบในคำสั่งเดียว

`healthcheck.sh` เป็น bash script (ต้องมี bash + curl) รันใน **Git Bash** หรือ **CloudShell** (cmd/PowerShell รันไม่ได้):

```bash
bash cloud/infra/healthcheck.sh            # --no-gee = ข้ามการเรียก GEE
```

แสดง PASS / WARN / FAIL ทีละส่วน: credentials, bucket, ingest, relay, hub, API, Lambda, Step Functions, schedule, อีเมล SNS, Glue/Athena, GEE และจำนวนไฟล์ในแต่ละ zone WARN = ยังไม่พร้อมแต่ไม่ผิด (เช่น ยังไม่มีข้อมูล ยังไม่กดยืนยันอีเมล)

### ตรวจทีละส่วนด้วยมือ

```
terraform -chdir=cloud/infra output -raw api_url
curl <api_url>/devices                       # ต้องได้รายชื่ออุปกรณ์
curl http://<eip>:8080/health                # relay
curl http://<eip>:8081/healthz               # hub
aws s3 ls s3://<bucket>/raw/csv/ --recursive # มีไฟล์หลังบอร์ดอัปโหลด
```

PowerShell มี `curl` เป็นชื่อแฝงของ `Invoke-WebRequest` ให้พิมพ์ `curl.exe` แทน

### เปิดเว็บ

เปิด `web_url` ในเบราว์เซอร์ ถ้าเป็น S3 website จะเป็น `http://` (เบราว์เซอร์อาจขึ้นว่า "ไม่ปลอดภัย" เป็นปกติ)

---

## ขั้น 11: เปลี่ยนเว็บเป็น HTTPS (CloudFront)

บัญชี AWS ใหม่สร้าง CloudFront ไม่ได้จนกว่า AWS จะยืนยันบัญชี (`AccessDenied: Your account must be verified before you can add new CloudFront resources`)

1. เปิดเคสที่ **AWS Support Center → Create case → Account and billing** วาง error ทั้งข้อความ
2. ระหว่างรอ ใช้ `web_cdn_enabled = false` (เว็บเป็น S3 website แบบ HTTP กราฟสดต่อ `ws://` ตรงไปที่ hub)
3. ได้รับยืนยันแล้ว ลบบรรทัด `web_cdn_enabled = false` แล้ว `python cloud/infra/deploy.py` ใหม่ → `web_url` เป็น `https://xxxx.cloudfront.net` และกราฟสดเปลี่ยนเป็น `wss://<cloudfront>/live`

ถ้าตอนใช้ S3 website ขึ้น `AccessDenied` ที่ `PutBucketPolicy` แปลว่าเปิด Block Public Access ระดับบัญชีไว้ ต้องปิดที่ **S3 console → Block Public Access settings for this account**

---

## Deploy ซ้ำเมื่อโค้ดเปลี่ยน

| เปลี่ยนอะไร | ทำอะไร |
|---|---|
| โค้ด Lambda, Terraform, เว็บ | `python cloud/infra/deploy.py` (build เว็บใหม่ทุกครั้ง เพราะ Terraform อ่านรายชื่อไฟล์ใน `web/dist` ตอน plan) |
| แค่ infra | `python cloud/infra/deploy.py --skip-web` |
| เพิ่มเครื่อง / station ใน `cloud/pipeline/common/devices.csv` | สร้าง token (ขั้น 4) เพิ่ม hash ใน tfvars แล้ว `deploy.py` (ตาราง Glue อ่านรายชื่อเครื่องจากไฟล์นี้) |
| firmware | flash บอร์ดอย่างเดียว ไม่ต้อง deploy |

ไม่ต้องรัน `post_apply.py` ซ้ำ เพราะ pipeline รันเองทุกชั่วโมง (IoT) ทุกวัน (ดาวเทียม) และหลัง merge / รายสัปดาห์ (analytics)

---

## แก้ปัญหาที่เจอบ่อย

| อาการ | สาเหตุ / วิธีแก้ |
|---|---|
| `'terraform' not found on PATH` (หรือ aws/npm) | ยังไม่ติดตั้ง หรือติดตั้งแล้วยังไม่ได้เปิด terminal ใหม่ (ขั้น 1) |
| `'tsc' is not recognized` / `'vite' is not recognized` | `web/node_modules` ติดตั้งไม่ครบ รัน `python cloud/infra/deploy.py --npm-ci` |
| `python_cmd 'python' not found` | เครื่องมีแค่ `python3` → ใส่ `python_cmd = "python3"` ใน tfvars |
| `terraform.tfvars is missing` | ยังไม่ได้ทำขั้น 5 |
| `explicit deny in a service control policy` | region ผิด รัน `aws configure set region ap-southeast-2` และเช็กตัวแปร `region` ใน tfvars |
| `ExpiredToken` / `InvalidClientTokenId` | access key ผิดหรือถูกลบ ทำขั้น 2 ใหม่ |
| `BucketAlreadyExists` | ชื่อ bucket ซ้ำทั่วโลก เปลี่ยน `bucket_name` |
| apply ล้มตอน `terraform_data.bucket` | ไม่มี aws CLI หรือ `python_cmd` ผิด หรือสร้าง bucket เอง: `aws s3api create-bucket --bucket <ชื่อ> --region ap-southeast-2 --create-bucket-configuration LocationConstraint=ap-southeast-2` แล้ว deploy ซ้ำ |
| `Your account must be verified before you can add new CloudFront resources` | ดูขั้น 11 |
| `AccessDenied` ที่ `PutBucketPolicy` ของเว็บ | ปิด Block Public Access ระดับบัญชี (ขั้น 11) |
| `AccessDenied` ที่ budgets | ใส่ `budget_limit_usd = 0` แล้ว deploy ใหม่ |
| Step Functions ขึ้น `Lambda.TooManyRequestsException` (429) | บัญชีใหม่มี Lambda concurrency แค่ 10 state machine ทุกตัว retry เอง (backoff สูงสุด 6 ครั้ง) ถ้ายังล้ม รอแล้วรันซ้ำ หรือขอเพิ่ม quota ที่ **Service Quotas → AWS Lambda → Concurrent executions** อย่าสั่ง satellite/merge หลายรอบพร้อมกัน |
| ได้อีเมลแจ้งเตือนรัวๆ ตอนเติมข้อมูล | เกิดถ้าเรียก Lambda ดาวเทียมเองทีละฉาก ให้ใช้ `post_apply.py` ซึ่งปิด trigger ให้ระหว่างทำ |
| `iot: some chunks failed` ใน `post_apply.py` | token ผิด (401) หรือ hash ยังไม่อยู่ใน `device_token_hashes` แก้แล้วรัน `post_apply.py iot` ซ้ำ |
| `satellite-test` / `satellite` error ตอนแลก token | ฝั่ง Google ยังตั้ง WIF ไม่ครบ หรือ `gee_wif.provider_id` ไม่ตรง account นี้ (ขั้น 7) |
| build layer ดาวเทียมล้ม | ต้องมี Python + pip และออกเน็ตได้ หรือ build เองแล้วตั้ง `gee_layer_zip` |
| `AlreadyExists` ของตาราง Glue | ตารางที่สร้างนอก Terraform ลบรายการนั้นใน Glue แล้ว deploy ใหม่ |
| บอร์ดขึ้น `code=-1` / `SSL - Memory allocation failed` | ใส่ URL เป็น `https://` ให้ใช้ `relay_url` (`http://…:8080/ingest`) |
| บอร์ดขึ้น `code=-1 connection refused` | EC2 ยังไม่ขึ้น (รอ 2–3 นาที) หรือ IP ผิด เช็ก `curl http://<eip>:8080/health` |
| เว็บไม่มีอาคาร 3D | ไม่ได้วาง `web/public/data/buildings.geojson` ก่อน build (ขั้น 6) |
| `no space left on device` บน CloudShell | home เต็ม **อย่าปิดหน้าต่างและอย่า apply ซ้ำ** ลบ `~/.cache/pip`, `cloud/satellite/layer/build/`, `.terraform/` แล้วคัดลอก JSON ของ state ที่ Terraform พิมพ์ไว้ลง `errored.tfstate` แล้ว `terraform state push errored.tfstate` จากนั้นตั้ง `TF_DATA_DIR` (ขั้น 1) แล้ว init + apply ใหม่ |
| ไม่ได้อีเมลแจ้งเตือน | ยังไม่กดยืนยัน (ขั้น 9.1) |

ดู log ของ Lambda: CloudWatch → Log groups → `/aws/lambda/iot-dt-<ชื่อ>`
ดู log ของ relay/hub: `aws ssm start-session --target <relay_instance_id>` แล้ว `sudo journalctl -u iot-dt-relay -f` (หรือ `iot-dt-hub`) ไม่มี SSH

---

## ลบทั้งหมด

```
terraform -chdir=cloud/infra destroy
```

ลบทุก resource รวม bucket ของเว็บ **ยกเว้น bucket ของ data lake กับข้อมูลข้างใน** (ตั้งใจให้ปลอดภัย) ถ้าต้องการลบจริง ตรวจให้แน่ใจก่อนแล้ว:

```
aws s3 rb s3://<bucket> --force
```

ตาราง Iceberg `cell_period` ไม่อยู่ใน Terraform state ถ้าจะลบ ให้ `DROP TABLE` ใน Athena แล้วลบ `curated/cell_period/` และ `curated/_success/merge/` เอง
