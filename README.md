# Garmin AI Connector (unofficial)

ให้ Claude อ่านข้อมูล Garmin **ของคุณเอง** ได้ เช่น การนอน, HRV, stress, Body Battery, อัตราการเต้นหัวใจ, กิจกรรมออกกำลังกาย, น้ำหนัก และค่าความฟิต โดยใช้ **Garmin Connect Personal API key ของคุณเอง**

> โปรเจกต์นี้ไม่ใช่ผลิตภัณฑ์ของ Garmin และไม่ได้รับการรับรองจาก Garmin
> _Unofficial; not affiliated with or endorsed by Garmin._

[English below](#english)

## ความเป็นส่วนตัว: ข้อมูลไปที่ไหนบ้าง

```
เครื่องของคุณ (Claude Desktop + extension นี้) ──key──▶ Garmin
            │
            └── ข้อมูลที่คุณถาม ──▶ AI ที่คุณกำลังคุยด้วย (Claude)
```

- extension ทำงาน **บนเครื่องของคุณเท่านั้น** ไม่มี server กลาง ผู้พัฒนาไม่เห็น key และไม่เห็นข้อมูลของคุณ
- key ถูกส่งไปที่ Garmin เท่านั้น เพื่อแลกเป็น token ชั่วคราว (เก็บในหน่วยความจำ ไม่เขียนลงดิสก์)
- อ่านข้อมูลได้อย่างเดียว แก้ไขหรือลบข้อมูลใน Garmin ไม่ได้
- ตัดข้อมูลที่ไม่จำเป็นออกก่อนส่งให้ AI: พิกัด GPS, ID บัญชี, ชื่อและรูปของคนอื่น
- **ข้อมูลสุขภาพที่คุณถามจะถูกส่งให้ผู้ให้บริการ AI ที่คุณใช้** โปรดอ่านนโยบายความเป็นส่วนตัวของผู้ให้บริการนั้น
- ไม่มี telemetry

## ติดตั้ง (Claude Desktop บน Windows / macOS)

**1. สร้าง Personal API key ที่ Garmin**

1. เข้า <https://connect.garmin.com/app/settings/personalApiToken> (ล็อกอิน Garmin Connect)
2. กด **Create Key** และยอมรับเงื่อนไขของ Garmin
3. เลือกอายุ key (30 / 90 / 180 วัน หรือ 1 ปี)
4. คัดลอก key เก็บไว้ (**Garmin แสดง key ครั้งเดียว**)

**2. ติดตั้ง extension**

1. ดาวน์โหลดไฟล์ `garmin-ai-connector.mcpb` จากหน้า Releases
2. เปิด Claude Desktop → **Settings → Desktop app** → กด **Manage** ข้าง **Extensions** แล้วลากไฟล์ใส่ (หรือ **Advanced settings → Install Extension…**)
3. กด **Install** แล้ววาง key ในช่อง **Garmin Personal API key**
4. เปิดใช้งาน extension

ไม่ต้องติดตั้ง Node.js หรือโปรแกรมอื่นเพิ่ม

**3. ลองถาม Claude**

- "เมื่อคืนฉันนอนเป็นยังไง"
- "สรุปการวิ่ง 2 สัปดาห์ที่ผ่านมา และบอกว่าควรพักไหม"
- "HRV กับ Body Battery 7 วันล่าสุดสัมพันธ์กับความเครียดยังไง"

## ข้อจำกัด

- ใช้ได้กับ **Claude Desktop** เท่านั้น ส่วนบนมือถือหรือ AI เจ้าอื่น (ChatGPT, Gemini) ต้องใช้แบบ self-host ซึ่งจะทำในระยะถัดไป ดู [docs/DECISIONS.md](docs/DECISIONS.md)
- key หมดอายุตามที่ตั้งไว้ (สูงสุด 1 ปี) Garmin จะส่งอีเมลเตือนก่อน ให้สร้าง key ใหม่แล้วใส่ใน Settings → Desktop app → Extensions
- ช่วงวันที่ต่อการถามหนึ่งครั้งมีเพดาน (ส่วนใหญ่ 28–31 วัน) เพื่อไม่ให้ข้อมูลยาวเกินไป

## แก้ปัญหา

| ข้อความ                                   | วิธีแก้                                          |
| ---------------------------------------- | --------------------------------------------- |
| No Garmin Personal API key is configured | ใส่ key ใน Settings → Desktop app → Extensions |
| Garmin rejected the Personal API key     | key หมดอายุหรือถูกลบ ให้สร้างใหม่                   |
| Garmin rate limit reached                | รอสักครู่ แล้วถามช่วงวันที่สั้นลง                       |
| บัญชีอยู่บน garmin.cn                        | เปิดตัวเลือก **Use Garmin China server**         |

---

## English

Read-only access to **your own** Garmin Connect data from Claude Desktop, using **your own** Garmin Connect Personal API key.

- Runs locally. No central server; the authors never see your key or data.
- The key is sent only to Garmin, exchanged for a short-lived token kept in memory.
- GPS coordinates, account IDs and other people's names are removed before data reaches the model.
- Data you ask about is sent to the AI provider you chat with. No telemetry.

**Install:** create a key at <https://connect.garmin.com/app/settings/personalApiToken>, download `garmin-ai-connector.mcpb` from Releases, open Claude Desktop → Settings → Desktop app → Extensions (Manage), drag the file in, and paste the key.

## Tools

| Tool                         | Data                                             |
| ---------------------------- | ------------------------------------------------ |
| `garmin_get_day`             | One day: summary, sleep, HRV, activities         |
| `garmin_get_daily_summaries` | Daily wellness summaries (≤31 days)              |
| `garmin_get_sleep`           | Nightly sleep (≤31 days)                         |
| `garmin_get_hrv`             | Overnight HRV (≤31 days)                         |
| `garmin_get_stress`          | Daily stress (≤28 days)                          |
| `garmin_get_body_battery`    | Body Battery (≤31 days), optional intraday curve |
| `garmin_get_heart_rate`      | Heart rate for one day, optional samples         |
| `garmin_search_activities`   | Activities with key stats                        |
| `garmin_get_activity`        | Full detail of one activity                      |
| `garmin_get_weight`          | Weight (≤364 days)                               |
| `garmin_get_fitness_metrics` | VO2 max, Fitness Age, HR zones                   |
| `garmin_get_profile`         | Units, time zone, formats                        |

## Development

```bash
npm ci
npm run verify      # typecheck, lint, tests, build, validate, pack
```

Output: `dist/garmin-ai-connector.mcpb`.

- `src/core/`: runtime-agnostic Garmin client (only `fetch`), reused by the planned self-host Worker
- `src/tools.ts`: MCP tools
- `src/stdio.ts`: entry point for the `.mcpb` bundle
- `bundle/manifest.json`: MCPB manifest

## Credits

- Tool design inspired by [Mason-Levyy/garmin-personal-mcp](https://github.com/Mason-Levyy/garmin-personal-mcp) (MIT).
- API behaviour from Garmin's [Personal API docs](https://developer.garmin.com/gc-developer-program/personal/swagger-docs/) and [connect-personal-api-python](https://github.com/garmin/connect-personal-api-python) (Apache-2.0).

## License

MIT, provided "AS IS" without warranty. See [LICENSE](LICENSE). Garmin and Garmin Connect are trademarks of Garmin Ltd. or its subsidiaries.
