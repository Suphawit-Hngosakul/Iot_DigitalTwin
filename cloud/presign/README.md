# cloud/presign (issue #21) — ยังไม่ได้ทำ

โฟลเดอร์นี้ยังมีแค่ README ยังไม่มีโค้ดและไม่อยู่ใน Terraform ต้องออกแบบอัป WAV ใหม่ก่อน (#20) เพราะบอร์ดทำ TLS ระหว่างอัดเสียงไม่ได้ (D20)

สิ่งที่วางแผนไว้ (spec 21):


`POST /presign` + token + ชื่อไฟล์ → คืน presigned PUT URL อายุ 5 นาที
บังคับ path ให้อยู่ใต้ `raw/audio/device_id=<เครื่องนั้น>/` เท่านั้น
