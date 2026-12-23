# บอทเงิน (LINE)

บอท LINE สำหรับจดรายรับรายจ่าย ตั้งบิลรายเดือน และเตือนบิลตอน 7 โมงเช้า
ทำงานบน Cloudflare Workers + D1 (ฟรี)

- `worker.js` โค้ดบอททั้งหมด
- `wrangler.toml` ตั้งค่า Worker, ฐานข้อมูล D1 และเวลาเตือน

ความลับ (ตั้งใน Cloudflare เท่านั้น ห้ามใส่ในไฟล์นี้): `LINE_CHANNEL_SECRET`, `LINE_CHANNEL_ACCESS_TOKEN`
