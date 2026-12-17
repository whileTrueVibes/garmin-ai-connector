# Garmin AI Connector (unofficial)

MCP server ที่ให้ AI (Claude, ChatGPT ฯลฯ) อ่านข้อมูล Garmin Connect ของเจ้าของเองผ่าน Garmin Personal API key แบบอ่านอย่างเดียว มี 2 รูปแบบ: `.mcpb` ติดตั้งบนเครื่อง (Claude Desktop) และ server บน Cloudflare Workers ที่แต่ละคน deploy เอง (กำลังทำใน spec `001-cloudflare-self-host`)

## เกี่ยวกับเจ้าของโปรเจกต์ (อ่านก่อนทำงาน)

- ทุกงานที่ส่งมอบต้องมาพร้อมหลักฐาน: ผลรันคำสั่ง, test ที่ผ่าน, screenshot พร้อมระดับความมั่นใจ 1–5
- ตอบเป็นภาษาไทย ส่วนโค้ด ชื่อตัวแปร คอมเมนต์ และ commit message เป็นภาษาอังกฤษ
- ถ้าไม่แน่ใจให้ถาม อย่าเดา และอย่าทำงานเกินกว่าที่โจทย์กำหนด
- โหมดรายงาน: `report_mode: dev`
- ทำงานตามลำดับขั้นของ skill `tstack-sdlc` (setup, specify, plan, implement, review, qa, release, operate, maintain, hotfix)

## Stack (ห้ามเปลี่ยนเอง ถ้าจะเปลี่ยนต้องถามก่อน)

- Node.js ≥ 22.12 (wrangler 4 ต้องใช้; `.mcpb` รันบน Node ของ Claude Desktop ≥ 20) + TypeScript strict (`tsconfig.json`), ESM
- MCP SDK v2 (`@modelcontextprotocol/server`) + Zod ตรวจ input ของ tool
- esbuild สร้าง `bundle/server/index.cjs`, `@anthropic-ai/mcpb` แพ็ก `.mcpb`
- Biome (format + lint), Vitest (test)
- Cloudflare Workers + Wrangler (เพิ่มใน spec 001 หลังผ่าน Spike)
- ไม่มีฐานข้อมูล ไม่เก็บข้อมูลสุขภาพไว้ที่ใดเลย ฝั่ง Worker เก็บแค่สถานะ OAuth ใน KV
- ต้องใช้ได้ทั้ง **Windows และ macOS** (ทั้งเครื่องพัฒนา, คนที่ deploy และ `.mcpb`)

## คำสั่ง

| คำสั่ง               | ทำอะไร                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `npm ci`           | ติดตั้ง dependency ตาม lockfile                                                                                        |
| `npm run verify`   | typecheck + lint + test + build + `mcpb validate` + pack ต้องผ่านก่อนบอกว่างานเสร็จทุกครั้ง                                 |
| `npm run lint:fix` | ให้ Biome จัดรูปแบบไฟล์ (รวม `.md`)                                                                                     |
| `npm audit` + OSV  | ตรวจช่องโหว่ dependency; ก่อนเพิ่มแพ็กเกจใหม่ให้รัน `scripts/check-package.mjs <name>@<version>` ของ skill `tstack-security` |
| e2e                | ยังไม่มี ใช้ `npm run dev:worker` + MCP Inspector ทดสอบด้วยมือ (task 005)                                                 |
| db:migrate         | ไม่มี (โปรเจกต์ไม่มีฐานข้อมูล)                                                                                             |

## helper ตรวจสิทธิ์

`src/worker/app.ts`: `OAuthProvider` ห่อ `/mcp` ทั้งหมด (ตรวจ token, หมดอายุ, resource) และ `apiHandler` ตรวจ `props.epoch === env.SESSION_EPOCH` ก่อนเรียก tool ทุกครั้ง `src/worker/login.ts`: หน้า `/authorize` ตรวจ `OWNER_PASSWORD` (SHA-256 + `timingSafeEqual`) หลังนับ `LOGIN_LIMITER` และใช้ `beginConsent`/`approveConsent` ของ library กัน CSRF

## กติกาเด็ดขาด

กติกาที่เป็นตัวหนังสือคือชั้นที่อ่อนที่สุด คอลัมน์ "บังคับด้วยอะไร" ต้องตรงความจริงเสมอ กติกาที่ยังไม่มีตัวบังคับคือกติกาที่อาจถูกข้ามโดยไม่มีใครรู้

### กระบวนการ

| กติกา                                                                  | บังคับด้วยอะไร                                    |
| --------------------------------------------------------------------- | ---------------------------------------------- |
| ทำงานตาม `spec.md`, `plan.md`, `tasks.md` เท่านั้น งานนอกแผนต้องหยุดถามก่อน | `/tstack-sdlc review` เทียบกับ spec ทุกเกณฑ์       |
| ทำทีละงาน แต่ละงานมี test และ `npm run verify` ผ่านก่อน commit             | ยังไม่มีตัวบังคับ (ยังไม่มี git hook และ CI)            |
| ทำงานบน branch `feat/...` หรือ `fix/...` ห้าม push ตรงเข้า `main`        | ยังไม่มีตัวบังคับ (ยังไม่มี remote)                     |
| ห้าม merge, push หรือ deploy เอง ให้รอเจ้าของพิมพ์ "ยืนยัน"                   | ยังไม่มีตัวบังคับ ต้องจำเอง                           |
| ห้าม commit ด้วย `--no-verify`                                          | ยังไม่มีตัวบังคับ ตรวจย้อนหลังใน `/tstack-sdlc review` |
| พัง 2 ครั้งด้วยสมมติฐานเดียวกัน ให้ทดสอบสมมติฐานก่อน พัง 3 ครั้งให้หยุดแล้วรายงาน     | ยังไม่มีตัวบังคับ (เป็นวิจารณญาณ)                      |

### ความถูกต้อง (ห้ามทำเพื่อให้ผ่าน)

| กติกา                                                                                | บังคับด้วยอะไร                                                             |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| ห้ามแก้หรือลบ test ให้ผ่าน ถ้า test ขัดกับ spec ให้หยุดถาม                                    | `/tstack-sdlc review` ดู diff ของไฟล์ test ทุกครั้ง                          |
| ห้าม `any`, `@ts-ignore`, `@ts-expect-error`, `biome-ignore` ถ้าจำเป็นจริงต้องถามก่อน     | Biome `recommended` จับ `any` ได้บางส่วน ที่เหลือตรวจใน `/tstack-sdlc review` |
| ห้ามเพิ่มหรืออัปเกรด dependency เอง ต้องบอกเหตุผล ใช้เวอร์ชันที่ออกมาแล้ว ≥ 7 วัน และตรวจ OSV ก่อน | `/tstack-sdlc review` และติดตั้งจาก lockfile (`npm ci`)                    |
| ห้ามปิดหรือลดความเข้มของ typecheck, lint (`biome.json`), test และ rate limit            | `/tstack-sdlc review` ดู diff ของไฟล์ config ทุกครั้ง                        |

### ข้ามระบบปฏิบัติการ (Windows + macOS)

| กติกา                                                                                                               | บังคับด้วยอะไร                                                                        |
| ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| script ใน `package.json` ต้องเป็น Node หรือคำสั่งที่ใช้ได้ทั้ง Windows และ macOS ห้ามใช้ bash ล้วน (`rm -rf`, `cp`, `export X=`) | clone ใหม่บน Windows แล้ว `npm run verify` (ทำใน task 001) และ `/tstack-sdlc review` |
| ไฟล์ข้อความใน repo เป็น LF ทุก OS                                                                                      | `.gitattributes` (`* text=auto eol=lf`) และ Biome ตอน `verify`                     |
| คู่มือที่มีคำสั่งต่างกันตาม OS ต้องเขียนแยก Windows (PowerShell) กับ macOS (Terminal)                                           | `/tstack-sdlc review` และเพื่อนทดลองทั้งสอง OS (task 008b)                             |

### ความเรียบง่าย

| กติกา                                                                                                                                  | บังคับด้วยอะไร                            |
| ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| ก่อนเขียนโค้ด เลือกขั้นแรกที่ใช้ได้: ของที่มีใน repo (`src/core/`) → ของ platform (`fetch`, `crypto.subtle`, `Intl`) → dependency เดิม → ค่อยเขียนใหม่ | `/tstack-sdlc review`                  |
| ห้ามเพิ่ม dependency ใหม่เพื่องานไม่กี่บรรทัด                                                                                                   | `/tstack-sdlc review`                  |
| ห้ามตัดเพื่อความสั้น: การตรวจที่เส้นแบ่งความเชื่อใจ, error handling, ความปลอดภัย                                                                   | `/tstack-sdlc review` และ test         |
| ทางลัดที่รับไว้ต้องมีคอมเมนต์ `shortcut: <ขีดจำกัด>, <เมื่อไหร่ค่อยอัปเกรด>` และแถวใน `docs/DECISIONS.md`                                            | ตอน release ค้นคำว่า `shortcut:` ทั้ง repo |

### ความปลอดภัย

| กติกา                                                                                                                                                                                                                                         | บังคับด้วยอะไร                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| ห้าม log, print หรือส่งกลับใน error: Garmin API key, access token, `OWNER_PASSWORD`, token ของ OAuth และข้อมูลสุขภาพ **ข้อยกเว้นเดียว (เจ้าของอนุมัติ 2026-12-17):** `scripts/setup.mjs` แสดง `OWNER_PASSWORD` ที่เพิ่งสุ่มได้บนจอครั้งเดียว เฉพาะเมื่อ stdout เป็น TTY | test ตรวจ `console` (task 005, รวม log เหตุการณ์ login จาก task 006), test ของสคริปต์ setup (task 008a) และ `/tstack-sdlc review` |
| ความลับอยู่ใน Worker secret หรือ `.dev.vars` / ช่อง sensitive ของ `.mcpb` เท่านั้น ห้าม commit และห้ามวางใน chat                                                                                                                                       | `.gitignore` และ gitleaks (รันด้วยมือก่อน commit, ยังไม่อยู่ใน hook)                                                                  |
| ทุก path ของ Worker ต้องผ่าน OAuth ก่อน ยกเว้น path สาธารณะของขั้นตอน OAuth เอง (`/.well-known/*`, `/authorize`, `/token`, `/register`)                                                                                                             | `test/worker/gates.test.ts` (สแกนทุก path × method)                                                                            |
| input ของทุก tool ผ่าน Zod schema ก่อนใช้                                                                                                                                                                                                        | schema ใน `src/tools.ts` และ test                                                                                             |
| เรียก Garmin ได้เฉพาะ endpoint อ่านอย่างเดียวที่กำหนดไว้ใน `src/core/client.ts` ห้าม fetch URL ที่ผู้ใช้หรือ AI กำหนดเอง                                                                                                                                    | `/tstack-sdlc review`                                                                                                         |
| ข้อความ error ที่ส่งกลับต้องไม่มีรายละเอียดภายใน (stack trace, key, response ดิบของ Garmin)                                                                                                                                                            | test ของ tool และ `/tstack-sdlc review`                                                                                       |
| หน้า login ต้องมี rate limit และข้อความผิดแบบกลางๆ                                                                                                                                                                                                | test ใน task 005                                                                                                              |

### การแก้บั๊ก

| กติกา                                                          | บังคับด้วยอะไร                                      |
| ------------------------------------------------------------- | ------------------------------------------------ |
| แก้ที่จุดแรกที่ระบบเริ่มผิด ห้ามกลืน error หรือใส่ค่า default เพื่อให้อาการหาย | test ที่ทำให้บั๊กเกิดซ้ำได้ก่อนแก้ (`/tstack-sdlc hotfix`) |
| เจอความผิดแบบหนึ่ง ให้แก้ทุกจุดที่ผิดแบบเดียวกัน                          | `/tstack-sdlc review`                            |

## โครงไฟล์

- `src/core/`: ใช้ร่วมกันทุกรูปแบบ (`token.ts` แลก/ต่ออายุ token, `client.ts` เรียก Garmin)
- `src/tools.ts`: 12 tool ของ MCP, `src/server.ts`: สร้าง MCP server
- `src/stdio.ts`: จุดเริ่มของ `.mcpb` (อ่าน key จาก env)
- `src/worker.ts`: จุดเริ่มของ Worker (export แค่ `default`), `src/worker/app.ts`: OAuth + `/mcp` + time zone, `src/worker/login.ts`: หน้า login, `wrangler.jsonc`: config ของ Worker
- `bundle/manifest.json`: manifest ของ `.mcpb` (รองรับ `darwin`, `win32`)
- `scripts/build.mjs`: build ด้วย esbuild และตรวจเลขเวอร์ชันให้ตรงกัน
- `test/`: test ของ Vitest

## เอกสาร

- `docs/DECISIONS.md`: สมุดบันทึกการตัดสินใจ (ADR) และทะเบียน `shortcut:`
- `docs/specs/<NNN-ชื่อ>/`: `spec.md`, `plan.md`, `tasks.md`, และผลตรวจ `review.md` กับ `qa.md`
- `README.md`: วิธีติดตั้งและใช้งาน
