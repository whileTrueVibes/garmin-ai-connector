# Garmin AI Connector (unofficial)

ให้ Claude (และ ChatGPT แบบ self-host) อ่านข้อมูล Garmin **ของคุณเอง** ได้ เช่น การนอน, HRV, stress, Body Battery, อัตราการเต้นหัวใจ, กิจกรรมออกกำลังกาย, น้ำหนัก และค่าความฟิต โดยใช้ **Garmin Connect Personal API key ของคุณเอง**

> โปรเจกต์นี้ไม่ใช่ผลิตภัณฑ์ของ Garmin และไม่ได้รับการรับรองจาก Garmin
> _Unofficial; not affiliated with or endorsed by Garmin._

[English below](#english)

## ความเป็นส่วนตัว: ข้อมูลไปที่ไหนบ้าง (Claude Desktop)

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

- extension `.mcpb` ใช้ได้กับ **Claude Desktop** เท่านั้น ถ้าจะใช้บนมือถือหรือ ChatGPT ให้ใช้แบบ [self-host](#ใช้บนมือถือหรือ-chatgpt-self-host)
- key หมดอายุตามที่ตั้งไว้ (สูงสุด 1 ปี) Garmin จะส่งอีเมลเตือนก่อน ให้สร้าง key ใหม่แล้วใส่ใน Settings → Desktop app → Extensions
- ช่วงวันที่ต่อการถามหนึ่งครั้งมีเพดาน (ส่วนใหญ่ 28–31 วัน) เพื่อไม่ให้ข้อมูลยาวเกินไป

## แก้ปัญหา

| ข้อความ                                   | วิธีแก้                                                                                                           |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| No Garmin Personal API key is configured | ใส่ key ใน Settings → Desktop app → Extensions (self-host: `npx wrangler secret put GARMIN_PERSONAL_API_KEY`)   |
| Garmin rejected the Personal API key     | key หมดอายุหรือถูกลบ ให้สร้างใหม่แล้วใส่แทนที่เดิม                                                                        |
| Garmin rate limit reached                | รอสักครู่ แล้วถามช่วงวันที่สั้นลง                                                                                        |
| Could not reach Garmin                   | รอสักครู่แล้วลองใหม่ ถ้ายังไม่ได้ให้ตรวจอินเทอร์เน็ต                                                                        |
| บัญชีอยู่บน garmin.cn                        | เปิดตัวเลือก **Use Garmin China server** (self-host: `npx wrangler secret put GARMIN_USE_CHINA_SERVER` ใส่ `true`) |

## ใช้บนมือถือหรือ ChatGPT (self-host)

ถ้าอยากถามจาก **Claude บนเว็บและมือถือ** หรือ **ChatGPT** ต้อง deploy server ของคุณเองบน Cloudflare Workers (แพ็กฟรี) server หนึ่งตัวมีเจ้าของคนเดียวคือคุณ ใช้เวลาราว 20 นาที และใช้คอมพิวเตอร์ (Windows หรือ macOS) แค่ตอนติดตั้งครั้งแรก

**ต้องมีก่อน**

- Garmin Personal API key (ขั้น 1 ของหัวข้อติดตั้งด้านบน)
- บัญชี Cloudflare (สมัครฟรีที่ <https://dash.cloudflare.com/sign-up>)
- Claude หรือ ChatGPT แพ็กที่เพิ่ม custom connector / MCP server เองได้

### ข้อมูลไปที่ไหน (self-host)

```
Claude / ChatGPT ──token──▶ server ของคุณ (Cloudflare Worker) ──key──▶ Garmin
```

- server อยู่ในบัญชี Cloudflare **ของคุณ** ผู้พัฒนาไม่เห็น key รหัสผ่าน หรือข้อมูลของคุณ คุณเป็นผู้ควบคุมข้อมูลของตัวเอง
- key และรหัสผ่านเก็บเป็น secret ของ Cloudflare ไม่อยู่ในโค้ดหรือในเครื่องของคุณ
- ข้อมูลสุขภาพ **ผ่าน Cloudflare** ตอนคุณถาม แล้วส่งต่อให้ AI โดยไม่ถูกเก็บไว้ที่ server
- Cloudflare KV เก็บแค่ข้อมูลการเชื่อมต่อ (แอป AI ที่ลงทะเบียนและ token) และหมดอายุเอง: access token 1 ชม., refresh token 30 วัน, แอปที่ลงทะเบียน 90 วัน
- **ข้อมูลที่คุณถามจะถูกส่งให้ผู้ให้บริการ AI ที่คุณใช้** (Anthropic หรือ OpenAI) และผ่าน Cloudflare ในฐานะผู้ให้บริการ server โปรดอ่านนโยบายความเป็นส่วนตัวของทั้งสองฝั่ง
- ใครรู้ URL ก็เปิดหน้า login ได้ แต่เรียกข้อมูลไม่ได้ถ้าไม่รู้รหัสผ่าน (ใส่ผิดเกิน 5 ครั้งใน 1 นาทีจะถูกพักไว้ 1 นาที)

### ขั้นที่ 1: ติดตั้ง Node.js 22.12 ขึ้นไป

**Windows (PowerShell):**

```powershell
winget install OpenJS.NodeJS.LTS
```

ปิดหน้าต่าง PowerShell แล้วเปิดใหม่ (ถ้าไม่มี `winget` ให้ดาวน์โหลดตัวติดตั้ง **LTS** จาก <https://nodejs.org>)

**macOS (Terminal):** ดาวน์โหลดตัวติดตั้ง **LTS** (`.pkg`) จาก <https://nodejs.org> แล้วติดตั้ง

ตรวจด้วย `node -v` ต้องได้ `v22.12` ขึ้นไป

### ขั้นที่ 2: ดาวน์โหลดโค้ดแล้วเปิด terminal ในโฟลเดอร์

1. เปิด <https://github.com/whileTrueVibes/garmin-ai-connector> กดปุ่ม **Code → Download ZIP** แล้วแตกไฟล์ (หรือ `git clone https://github.com/whileTrueVibes/garmin-ai-connector.git` ถ้ามี git)
2. เปิด terminal ในโฟลเดอร์ที่มีไฟล์ `package.json`:
   - **Windows:** เปิดโฟลเดอร์นั้นใน File Explorer คลิกช่อง address bar พิมพ์ `powershell` แล้วกด Enter
   - **macOS:** เปิด Terminal พิมพ์ `cd ` (มีเว้นวรรค) ลากโฟลเดอร์มาวางในหน้าต่าง แล้วกด Enter

### ขั้นที่ 3: ตั้งชื่อ subdomain ของ `workers.dev` ก่อน deploy

URL ของ server จะเป็น `https://garmin-ai-connector.<subdomain>.workers.dev/mcp` และ subdomain ตั้งได้ครั้งเดียวต่อบัญชี (เปลี่ยนทีหลังแล้ว URL ของ connector ทุกตัวต้องเปลี่ยนตาม) ถ้ายังไม่เคยใช้ Workers ให้เข้า <https://dash.cloudflare.com> → **Workers & Pages** แล้วตั้งชื่อที่ต้องการ ถ้าข้ามขั้นนี้ wrangler จะถามชื่อตอน deploy ในขั้นที่ 4

### ขั้นที่ 4: ติดตั้งและ deploy (คำสั่งเหมือนกันทั้ง Windows และ macOS)

```
npm ci
npx wrangler login
npm run setup
```

- `npm ci` ติดตั้งโปรแกรมที่ต้องใช้ (ครั้งแรกใช้เวลา 1–2 นาที)
- `npx wrangler login` เปิดเบราว์เซอร์ให้ login Cloudflare แล้วกด **Allow**
- `npm run setup` ถาม Garmin key (วางแล้วกด Enter ตัวอักษรจะไม่แสดง) สุ่มรหัสผ่าน แล้ว deploy ให้
- **รหัสผ่านแสดงบนจอครั้งเดียว** ในกรอบ "อย่าก็อปส่วนนี้ให้ใคร" ให้จดลง password manager ทันที ต้องพิมพ์ทุกตัวรวมขีด (`-`)
- จบแล้วสคริปต์แสดง URL ที่ลงท้ายด้วย `/mcp` ให้ก็อปไว้ใช้ขั้นถัดไป

> **Windows:** ถ้า PowerShell ขึ้น `running scripts is disabled on this system` ให้ใช้ `npm.cmd` และ `npx.cmd` แทน เช่น `npm.cmd ci`, `npx.cmd wrangler login`, `npm.cmd run setup`

**ถ้า `npm run setup` ใช้ไม่ได้** ให้ตั้งค่าเองทีละคำสั่ง (wrangler จะถามค่า ให้วางแล้วกด Enter):

```
npx wrangler secret put GARMIN_PERSONAL_API_KEY
npx wrangler secret put OWNER_PASSWORD
npx wrangler secret put SESSION_EPOCH
npx wrangler deploy
```

`OWNER_PASSWORD` ต้องยาวอย่างน้อย 16 ตัวอักษร `SESSION_EPOCH` ใส่อะไรก็ได้ เช่น `1` แล้วเอา URL ที่ `deploy` แสดงมาต่อท้ายด้วย `/mcp`

### ขั้นที่ 5: เชื่อมกับ Claude และ ChatGPT

> deploy ครั้งแรกบน subdomain ใหม่ HTTPS อาจยังใช้ไม่ได้ **หลายนาที** ถ้าเชื่อมไม่ได้หรือเบราว์เซอร์บอกว่าการเชื่อมต่อไม่ปลอดภัย ให้รอ 5–10 นาทีแล้วลองใหม่

- **Claude (เว็บ):** <https://claude.ai> → **Settings → Connectors → Add custom connector** วาง URL `/mcp` แล้วกด **Connect** จะเปิดหน้า login ของ server คุณ ใส่รหัสผ่านแล้วกด **อนุญาต** เมื่อเชื่อมบนเว็บแล้ว แอป Claude บนมือถือใช้ได้ทันทีโดยไม่ต้อง login ซ้ำ
- **ChatGPT (เว็บ):** เพิ่ม custom MCP server / connector ด้วย URL เดียวกัน เลือกการยืนยันตัวตนแบบ **OAuth** แล้ว login ผ่านหน้าเดียวกัน

ลองถามเหมือนตัวอย่างด้านบน เช่น "เมื่อคืนฉันนอนเป็นยังไง"

### ดูแลหลังติดตั้ง

ทำในโฟลเดอร์เดิม (Windows ที่ถูกบล็อกใช้ `npx.cmd`):

| อยากทำอะไร                         | คำสั่ง                                                                               |
| ---------------------------------- | ---------------------------------------------------------------------------------- |
| key ของ Garmin หมดอายุ ใส่ key ใหม่   | `npx wrangler secret put GARMIN_PERSONAL_API_KEY` (มีผลทันที ไม่ต้อง deploy ใหม่)        |
| ตัดทุกแอป AI ที่เชื่อมไว้ (เช่น ทำมือถือหาย) | `npx wrangler secret put SESSION_EPOCH` ใส่ค่าใหม่ที่ไม่ซ้ำของเดิม แล้ว login ใหม่ในแอปที่ยังใช้ |
| ลืมรหัสผ่าน                           | `npm run setup` อีกครั้ง (ได้รหัสใหม่ และทุกแอปต้อง login ใหม่)                             |
| อัปเดตโค้ดเป็นรุ่นใหม่                   | ดาวน์โหลดโค้ดใหม่ แล้ว `npm ci` ตามด้วย `npx wrangler deploy` (secret เดิมยังอยู่)          |

### ลบทุกอย่าง

1. ลบ connector ใน Claude และ ChatGPT
2. ลบ server: `npx wrangler delete garmin-ai-connector`
3. ลบข้อมูลการเชื่อมต่อใน KV: `npx wrangler kv namespace delete garmin-ai-connector-oauth-kv` (ดูชื่อได้จาก `npx wrangler kv namespace list`)
4. ลบ key ที่ <https://connect.garmin.com/app/settings/personalApiToken>

### แก้ปัญหา (self-host)

| อาการ                                                     | วิธีแก้                                                                         |
| --------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `running scripts is disabled on this system` (Windows)    | ใช้ `npm.cmd` / `npx.cmd` แทน `npm` / `npx`                                   |
| `ต้องใช้ Node.js 22.12 ขึ้นไป`                                | ติดตั้ง Node.js LTS ตามขั้นที่ 1 แล้วเปิด terminal ใหม่                                |
| `ยังไม่ได้ login Cloudflare`                                 | `npx wrangler login` แล้วรัน `npm run setup` ใหม่                               |
| เชื่อม connector ไม่ได้ทันทีหลัง deploy ครั้งแรก                   | รอ HTTPS 5–10 นาที (ขั้นที่ 5)                                                    |
| หน้า login ขึ้น "ยังตั้งค่าไม่ครบ"                                | ยังไม่ได้ตั้ง `OWNER_PASSWORD` หรือสั้นกว่า 16 ตัว: รัน `npm run setup` ใหม่             |
| "รหัสผ่านไม่ถูกต้อง"                                           | พิมพ์ทุกตัวรวมขีด (`-`) ตามที่สคริปต์แสดง                                             |
| "ลองหลายครั้งเกินไป"                                         | รอ 1 นาทีแล้วลองใหม่                                                            |
| AI บอกให้เชื่อมต่อใหม่                                         | refresh token หมดอายุ (30 วัน) หรือเปลี่ยน `SESSION_EPOCH`: กดเชื่อมต่อแล้ว login ใหม่ |
| Cloudflare dashboard แสดง error `1102` / exceeded CPU บ่อย | request ใช้ CPU เกินเพดานของแพ็กฟรี (10 ms) ทางสำรองคือ Workers Paid ($5/เดือน)    |

ข้อความ error เรื่อง key ดูตาราง "แก้ปัญหา" ด้านบน

---

## English

Read-only access to **your own** Garmin Connect data from Claude Desktop, using **your own** Garmin Connect Personal API key.

- Runs locally. No central server; the authors never see your key or data.
- The key is sent only to Garmin, exchanged for a short-lived token kept in memory.
- GPS coordinates, account IDs and other people's names are removed before data reaches the model.
- Data you ask about is sent to the AI provider you chat with. No telemetry.

**Install (Claude Desktop):** create a key at <https://connect.garmin.com/app/settings/personalApiToken>, download `garmin-ai-connector.mcpb` from Releases, open Claude Desktop → Settings → Desktop app → Extensions (Manage), drag the file in, and paste the key.

### Self-host on Cloudflare (Claude web/mobile, ChatGPT)

Deploy your own single-owner server on Cloudflare Workers Free (~20 minutes). You need a Garmin Personal API key, a free Cloudflare account, and Node.js **22.12 or newer**.

**Where data goes:** `Claude / ChatGPT ──token──▶ your Cloudflare Worker ──key──▶ Garmin`. The server runs in **your** Cloudflare account; the authors never see your key, password or data. Health data passes through Cloudflare and goes to the AI provider you use; it is not stored. Cloudflare KV holds only connection data (registered AI apps and tokens), which expires on its own (access 1 h, refresh 30 days, apps 90 days).

1. **Node.js:** Windows (PowerShell) `winget install OpenJS.NodeJS.LTS`, then reopen PowerShell. macOS: install the LTS `.pkg` from <https://nodejs.org>. Check with `node -v`.
2. **Code:** <https://github.com/whileTrueVibes/garmin-ai-connector> → **Code → Download ZIP**, extract, and open a terminal in the folder that has `package.json` (Windows: type `powershell` in the File Explorer address bar; macOS: type `cd ` in Terminal and drop the folder in).
3. **workers.dev subdomain:** your URL will be `https://garmin-ai-connector.<subdomain>.workers.dev/mcp`. Pick the subdomain in the Cloudflare dashboard (**Workers & Pages**) before deploying, or when wrangler asks.
4. **Install and deploy** (same on both OSes):

   ```
   npm ci
   npx wrangler login
   npm run setup
   ```

   `npm run setup` asks for your Garmin key (hidden), generates a password and **shows it once**: save it, dashes included. It then deploys and prints your `/mcp` URL. On Windows, if PowerShell says `running scripts is disabled on this system`, use `npm.cmd` / `npx.cmd`. Manual fallback: `npx wrangler secret put GARMIN_PERSONAL_API_KEY`, `OWNER_PASSWORD` (16+ characters), `SESSION_EPOCH` (any value), then `npx wrangler deploy`.

5. **Connect:** Claude → **Settings → Connectors → Add custom connector**, paste the URL, sign in with your password; the mobile app then works too. ChatGPT: add a custom MCP server with the same URL and OAuth. HTTPS on a new subdomain can take several minutes after the first deploy.

**Maintenance:** new Garmin key → `npx wrangler secret put GARMIN_PERSONAL_API_KEY` (no redeploy). Sign out every AI app → set a new `SESSION_EPOCH`. Forgot the password → `npm run setup` again.

**Delete everything:** remove the connectors, `npx wrangler delete garmin-ai-connector`, `npx wrangler kv namespace delete garmin-ai-connector-oauth-kv` (see `npx wrangler kv namespace list`), and delete the key at Garmin.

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

- `src/core/`: runtime-agnostic Garmin client (only `fetch`), shared by the `.mcpb` and the Worker
- `src/tools.ts`: MCP tools
- `src/stdio.ts`: entry point for the `.mcpb` bundle
- `src/worker.ts`, `src/worker/`: Cloudflare Worker (OAuth, sign-in page, `/mcp`)
- `bundle/manifest.json`: MCPB manifest

Run the Worker locally with `npm run dev:worker` after copying the example secrets file (never commit `.dev.vars`):

```powershell
Copy-Item .dev.vars.example .dev.vars   # Windows (PowerShell)
```

```bash
cp .dev.vars.example .dev.vars          # macOS (Terminal)
```

## Credits

- Tool design inspired by [Mason-Levyy/garmin-personal-mcp](https://github.com/Mason-Levyy/garmin-personal-mcp) (MIT).
- API behaviour from Garmin's [Personal API docs](https://developer.garmin.com/gc-developer-program/personal/swagger-docs/) and [connect-personal-api-python](https://github.com/garmin/connect-personal-api-python) (Apache-2.0).

## License

MIT, provided "AS IS" without warranty. See [LICENSE](LICENSE). Garmin and Garmin Connect are trademarks of Garmin Ltd. or its subsidiaries.
