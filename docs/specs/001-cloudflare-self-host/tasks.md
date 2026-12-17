# งานย่อย: 001: Self-host MCP server บน Cloudflare

ลำดับ: ฐาน → Spike → ย้าย SDK → Worker → login → test → deploy → สคริปต์ setup → คู่มือ

- [x] 001: ตั้งกติกาโปรเจกต์ (`AGENTS.md`)  <!-- Risk: none -->
  - ครอบ: (ฐานของทุก task)
  - ครอบเพิ่ม: AC-17
  - ไฟล์: `AGENTS.md`, `.gitignore` (เพิ่ม `.dev.vars*` ยกเว้น `.dev.vars.example`, `.wrangler/`), `.gitattributes` (`* text=auto eol=lf` เพื่อให้ไฟล์เป็น LF บนทุก OS)
  - เนื้อหา: `report_mode: dev`, คำสั่ง `verify` / `audit` (`npm audit` + OSV), กฎ "ห้าม log key, token หรือข้อมูลสุขภาพ", กฎ "script ใน `package.json` ต้องเป็น Node หรือคำสั่งที่ใช้ได้ทั้ง Windows และ macOS ห้ามใช้ bash ล้วน", ตารางกติกาพร้อมคอลัมน์ "บังคับด้วยอะไร"
  - test ที่ต้องผ่าน: `npm run verify` ผ่านเหมือนเดิม, `git check-ignore .dev.vars` ต้องคืนผลว่าไฟล์ถูก ignore, และ clone ใหม่ลงโฟลเดอร์ชั่วคราวบนเครื่อง Windows นี้ (`core.autocrlf=true`) แล้ว `npm ci && npm run verify` ต้องผ่าน (ฝั่ง macOS ตรวจใน task 003 และ 008b)
  - เสร็จเมื่อ: มี `AGENTS.md` และ commit แรกของ repo (ตอนนี้ยังไม่มี commit เลย)

- [x] 002: [Spike] Worker โครงเปล่า + OAuth + SDK v2  <!-- Risk: auth, external-api -->
  - ครอบ: AC-01, AC-07 (ส่วน metadata)
  - timebox: 4 ชั่วโมง
  - ทำในโฟลเดอร์ทดลอง `spike/` แล้วลบทิ้ง: Worker ตัวเดียวที่มี `OAuthProvider` + `createMcpHandler` + tool `ping` + หน้า login ที่รับรหัสตายตัว รันด้วย `wrangler dev`
  - exit criteria (ต้องได้คำตอบทุกข้อ):
    1. `OAuthProvider` แบบ Worker ตัวเดียวยังใช้กับ `createMcpHandler` ได้ไหม
    2. metadata มี DCR, CIMD, S256 และ `authorization_response_iss_parameter_supported` ไหม
    3. MCP Inspector ทำขั้นตอน OAuth จนเรียก `ping` ได้บน localhost
    4. SDK v2 มี stdio transport สำหรับ `.mcpb` และวิธีย้าย `registerTool` จาก v1 คืออะไร
    5. CPU ต่อ request ของ tool ที่หนักที่สุด (`garmin_get_heart_rate` แบบมี samples) ใช้เวลาเท่าไหร่เมื่อเทียบกับเพดาน 10 ms
    6. Rate Limiting binding ใช้ได้บน Free plan ไหม
    7. ปุ่ม Deploy to Cloudflare ถาม secret ได้ไหม
    8. วิธีทดสอบ Worker (plain Vitest หรือ `vitest-pool-workers`)
  - ผล: จดลง `docs/DECISIONS.md` (ADR-002 หัวข้อ "ผล Spike") **ถ้าข้อ 1 หรือ 3 ไม่ผ่าน ให้หยุดแล้วกลับมาถามเจ้าของ**

- [x] 003: ย้าย MCP SDK v1 → v2 (ใช้ร่วมกันทั้ง `.mcpb` และ Worker)  <!-- Risk: external-api -->
  - ครอบ: AC-15
  - ไฟล์: `package.json`, `src/server.ts`, `src/tools.ts`, `src/stdio.ts`, `test/tools.test.ts`, `test/helpers.ts`
  - test ที่ต้องผ่าน: test เดิมทั้งหมดผ่านโดยไม่ลดเงื่อนไข, `npm run verify` ผ่าน (รวม `mcpb validate` และ `pack`)
  - ครอบเพิ่ม: AC-18
  - เสร็จเมื่อ: ติดตั้ง `.mcpb` ใหม่ใน Claude Desktop แล้ว `garmin_get_profile` ตอบได้บน **Windows** (เจ้าของกดติดตั้ง, L5) ส่วน **macOS** ให้เพื่อนที่ใช้ Mac ทดสอบในช่วง task 008b และถ้าไม่มี ให้จดเป็น "ยังไม่ได้ตรวจบน macOS"
  - ผล: Windows ผ่าน (เจ้าของติดตั้ง `.mcpb` ใน Claude Desktop แล้วถามโปรไฟล์ได้, L5, 2026-12-17); macOS ยังไม่ได้ตรวจ รอ task 008b

- [x] 004: Worker entry + เส้นทาง `/mcp` หลัง OAuth  <!-- Risk: auth, external-api -->
  - ครอบ: AC-01, AC-03, AC-10, AC-11, AC-13, AC-14, AC-19, AC-20
  - ไฟล์: `src/worker.ts`, `wrangler.jsonc`, `.dev.vars.example`, `tsconfig.json` (ถ้าต้องเพิ่ม types ของ Workers), `scripts/build.mjs` (ถ้าต้องแยก build), `src/core/dates.ts` (ฟังก์ชันคำนวณวันนี้ตาม time zone ที่ระบุ)
  - รายละเอียด:
    - `GarminClient` สร้างระดับโมดูลและสร้างใหม่เมื่อ key ใน env เปลี่ยน (รองรับ AC-14)
    - `today()` ของ Worker ใช้ time zone จากโปรไฟล์ Garmin (cache ระดับ isolate) ถ้าอ่านไม่ได้ใช้ var `TIMEZONE` และถ้าไม่มีอีกใช้ UTC (ใช้ `Intl.DateTimeFormat` ไม่เพิ่ม dependency)
    - ตรวจ `props.epoch === env.SESSION_EPOCH` ก่อนเรียก handler
    - ตั้ง `allowedHostnames` เป็นค่าเริ่มต้น `workers.dev`
  - test ที่ต้องผ่าน: `/mcp` ไม่มี token, token ปลอม, token หมดอายุ และ epoch ไม่ตรง ต้องได้ 401 และไม่มี fetch ไป Garmin, token ถูกต้องต้องเรียก tool ได้ (ใช้ fetch จำลอง), เวลา 23:30 UTC ของวันที่ 1 กับโปรไฟล์ `Asia/Bangkok` ต้องได้ "วันนี้" = วันที่ 2, และเมื่อโปรไฟล์ล้มเหลวต้อง fallback ไป `TIMEZONE` แล้วไป UTC ตามลำดับ
  - เสร็จเมื่อ: test ผ่าน (การทดสอบ `wrangler dev` + MCP Inspector ด้วย key จริงย้ายไปเป็นเกณฑ์ของ 005 ตามที่เจ้าของอนุมัติ 2026-12-17)
  - ผล: `npm run verify` ผ่าน, Worker test 17 ตัวผ่านใน workerd (L4); `wrangler dev` บนเครื่อง: `/mcp` ไม่มี token ได้ 401 + `resource_metadata`, metadata ใช้ origin ของ request, host อื่นได้ 404 (L4, curl); ชื่อ field time zone ในโปรไฟล์ Garmin ยังไม่ได้ยืนยันกับ key จริง (ทำใน 005)

- [x] 005: หน้า login + ตรวจรหัส + rate limit  <!-- Risk: auth -->
  - ครอบ: AC-02, AC-04 (ส่วน server), AC-08, AC-09, AC-12
  - ไฟล์: `src/worker/login.ts`, `src/worker.ts`, `wrangler.jsonc` (binding `LOGIN_LIMITER`)
  - test ที่ต้องผ่าน:
    - รหัสถูก → 302 พร้อม code
    - รหัสผิด → ข้อความกลาง ไม่มี code
    - ไม่ได้ตั้ง `OWNER_PASSWORD` หรือสั้นกว่า 16 ตัวอักษร → หน้าตั้งค่าไม่ครบ ไม่มี code
    - ผิดครั้งที่ 6 ใน 60 วินาที → 429
    - `clientName` ที่มี `<script>` ต้องถูก escape
    - `console` ไม่ได้รับ password หรือ key
  - เสร็จเมื่อ: test ผ่าน, login ผ่านเบราว์เซอร์บน `wrangler dev` ได้ และ MCP Inspector เรียก `garmin_get_profile` ได้ด้วย key จริงของเจ้าของ (ย้ายมาจาก 004) พร้อมยืนยันว่าอ่าน time zone จากโปรไฟล์ได้ (AC-19)
  - ผล: `npm run verify` ผ่าน, test หน้า login 17 ตัว + test `fetch` แบบ Workers 2 ตัว + test รูปแบบโปรไฟล์จริง 1 ตัว (L4); `wrangler dev` ด้วยค่าทดสอบ: รหัสผิด/ถูก/ครั้งที่ 6 = 200/302/429 และหน้า 375/1440 px ไม่มี console error (L4); เจ้าของ login ผ่าน MCP Inspector 2.18.0 ด้วย key จริง เห็น tool 12 ตัว เรียก `garmin_get_profile` และ `garmin_get_daily_summaries` ได้ โปรไฟล์มี `timeZone` ชั้นบนสุด (L5, 2026-12-17); ระหว่างทดสอบเจอและแก้บั๊ก `fetch` "Illegal invocation" ใน `src/core/` (ดู ADR-002)

- [x] 006: ทบทวน security ของ Worker  <!-- Risk: auth, pii -->
  - ครอบ: AC-10, AC-12 และ "สิ่งที่ต้องไม่เกิดขึ้น" ทั้งหมดใน spec
  - ทำ: รัน `tstack-security` โหมด build/review แบบ ASVS L2 กับส่วน auth, `npm audit`, OSV และ gitleaks (ถ้ามี) แล้วแก้สิ่งที่พบ
  - test ที่ต้องผ่าน: test สแกนทุกประตู (ไล่ทุก path ที่ไม่ใช่ public ต้องได้ 401) โดยพิสูจน์ก่อนว่า test ล้มจริงเมื่อเพิ่ม route เปล่า
  - เสร็จเมื่อ: ไม่มีข้อค้างระดับสูง
  - ผล: ไม่มีข้อค้างระดับสูง (รายละเอียดและความเสี่ยงที่เจ้าของยอมรับอยู่ใน ADR-002 หัวข้อ "ผลทบทวน security"); `npm run verify` ผ่าน 86 test; test สแกนทุกประตู 7 method × 39 path พิสูจน์แล้วว่าแดงเมื่อเพิ่ม route เปล่า, test open redirect พิสูจน์แล้วว่าแดงเมื่อ redirect ตาม query (L4); เพิ่ม CSP `default-src 'none'` + `nosniff` และ log เหตุการณ์ login ที่ไม่มีความลับ; หน้า login บน `wrangler dev` ยังแสดงสไตล์ครบ ไม่มี console error (L5, 2026-12-17); `npm audit --omit=dev` 0, OSV 5/5 ไม่พบ, gitleaks ประวัติ git สะอาด (L4); ลบโฟลเดอร์ `spike/` แล้ว (เจ้าของยืนยัน 2026-12-17) gitleaks ในโฟลเดอร์ทำงานเหลือแค่ `.wrangler/state` ของ `wrangler dev` ซึ่ง git ignore อยู่

- [x] 007: Deploy server ของเจ้าของ + เชื่อม Claude และ ChatGPT  <!-- Risk: auth, external-api -->
  - ครอบ: AC-01, AC-04, AC-05, AC-06, AC-07, AC-11
  - **ต้องได้คำว่า "ยืนยัน" จากเจ้าของก่อน deploy** (เป็นงาน non-local)
  - เจ้าของทำเอง: login Cloudflare (`wrangler login`), ตั้ง secret, เพิ่ม connector ใน Claude และ ChatGPT
  - test ที่ต้องผ่าน: MCP Inspector กับ URL จริง, Claude เว็บและมือถือเรียก 12 tool ได้, ChatGPT เรียก `garmin_get_day` ได้, เปลี่ยน `SESSION_EPOCH` แล้ว Claude ต้อง login ใหม่
  - เสร็จเมื่อ: บันทึกผลและ CPU time จาก dashboard ลง `qa.md` (L5)
  - ผล: deploy บน Workers Free ของเจ้าของแล้ว ผ่าน AC-01, AC-04, AC-05, AC-06, AC-07, AC-10, AC-11 และ AC-14 (L4/L5 ดู `qa.md`); แก้บั๊ก `http://` ได้ 500 ระหว่างทาง (เจ้าของอนุมัติ); CPU ของ `/mcp` เกิน 10 ms เป็นประจำ (P90 22.5 ms, สูงสุด 52 ms) แต่ยังไม่มี `exceededCpu` จึงแยกไปเป็นงาน 007b (เจ้าของอนุมัติ 2026-12-17)

- [x] 007b: ลด CPU ต่อ request ของ `/mcp` ให้อยู่ใต้เพดาน 10 ms ของ Workers Free  <!-- Risk: auth -->
  - ที่มา: task 007 วัดจริงได้ `/mcp` median 18 ms, สูงสุด 24 ms (ดู `qa.md` ข้อ 7 และ ADR-002 หัวข้อ "ผล deploy จริง") เจ้าของเลือกแก้ก่อน 008
  - ครอบ: ตัวชี้วัดข้อ 3 (7 วันบน Free ไม่ล้มเพราะ CPU)
  - ทำ: profile CPU ด้วย DevTools บน `wrangler dev` (เรียก tool ด้วย fetch จำลองหรือ key จริง) หาส่วนที่กิน CPU มากที่สุดก่อนแก้ ห้ามเดา แล้วแก้ทีละจุด (สมมติฐานที่ต้องพิสูจน์ก่อน: สร้าง MCP server และ schema ของ 12 tool ใหม่ทุก request)
  - ไฟล์: ขึ้นกับผล profile (คาดว่า `src/worker/app.ts`, `src/server.ts`) ถ้าต้องแตะ `src/tools.ts`, `src/core/` หรือเพิ่ม dependency ให้หยุดถาม
  - test ที่ต้องผ่าน: test เดิมทั้งหมดผ่านโดยไม่ลดเงื่อนไข (รวม auth gate, epoch และ `.mcpb`), `npm run verify` ผ่าน และถ้าเปลี่ยนการสร้าง server เป็นระดับ isolate ต้องมี test ที่พิสูจน์ว่า key ใหม่ (AC-14) และ time zone ยังมีผลกับ request ถัดไป
  - เสร็จเมื่อ: หลัง deploy ใหม่ (ต้องได้ "ยืนยัน") `wrangler tail` ของการเรียก tool จริงอย่างน้อย 10 ครั้งมี median < 10 ms และไม่มี `exceededCpu` บันทึกตัวเลขก่อน/หลังลง `qa.md` ถ้าลดไม่ได้ต่ำกว่าเพดาน ให้หยุดรายงานทางเลือก (ย่อ JSON, Workers Paid)
  - สถานะ (2026-12-17): **พักไว้** เจ้าของให้ทำ 008a ก่อนเพื่อลองใช้ ผล profile แล้ว (L4, workerd ผ่าน DevTools profiler, Garmin ปลอม): สมมติฐานเดิมผิด (`createServer` 0.13 ms), request ซ้ำใน isolate เดิม 1–7 ms แต่ request แรกของ isolate ใหม่ 21–27 ms ซึ่งราว 40% คือการสร้าง `Intl.DateTimeFormat` ครั้งแรก (12–16 ms ไม่ว่าแบบไหน) ที่เหลือคือ MCP SDK + zod รันครั้งแรก; ลองสร้าง `Intl` ใน global scope แล้ว request แรกเหลือ 14–16 ms. แผนที่เสนอรออนุมัติ (แผน A): ทำงานเริ่มต้น (`Intl` + `createServer` ด้วย client หลอก) ใน global scope ของ `src/worker.ts` แล้ว deploy วัดจริง เพราะเอกสาร Cloudflare ไม่ได้ยืนยันว่า CPU ของ global scope ไม่นับรวม request แรก (L2); สคริปต์วัดอยู่ใน scratchpad ของ session นี้ (ไม่ถาวร)
  - สถานะ (2026-12-17, ต่อ): เจ้าของอนุมัติแผน A ทำบน branch `feat/007b-cpu`: `warmUp()` ใน `src/worker/app.ts` (สร้าง `Intl` + `createServer` ด้วย client ที่ไม่ fetch) เรียกจาก global scope ของ `src/worker.ts`; test ใหม่ 2 ตัว (ไม่ fetch, request ถัดไปยังใช้ key และ time zone จริง) `npm run verify` ผ่าน 105 test (L4). วัดบนเครื่อง (workerd + DevTools profiler สุ่มทุก 50 µs ซึ่งทำให้ตัวเลขสูงกว่าจริง, Garmin ปลอม, `garmin_get_daily_summaries`, isolate ใหม่ 5 รอบ × 4 request): request แรก median 35.2 → 21.3 ms, request ถัดไป median 6.8 / 8.0 ms (L4). profile ของ request แรกที่เหลือ: ~9 ms อยู่ที่ WebCrypto ใน `deriveKeyFromToken` ของ OAuth library; ลองอุ่น WebCrypto ด้วย key หลอกใน global scope แล้วไม่ลด (24.8 ms) จึงไม่ใส่. **รอ "ยืนยัน" เพื่อ deploy แล้ววัดด้วย `wrangler tail`** เพราะยังไม่รู้ว่า Cloudflare นับ CPU ของ global scope รวมกับ request แรกไหม (L2)
  - ผล: เจ้าของยืนยัน deploy (version `2f265990`) แล้วเรียก tool จาก Claude 10 ครั้ง: CPU median 8.5 ms (เดิม 18 ms), เกิน 10 ms 4/10 (เดิม 11/13), ไม่มี `exceededCpu` (L4, ดู `qa.md` หัวข้อ task 007b) ผ่านเกณฑ์ "เสร็จเมื่อ"; ยังไม่ merge เข้า `main` (รอ "ยืนยัน")

- ~~008: คู่มือ deploy สำหรับเพื่อน + เพื่อนทดลอง~~ แตกเป็น 008a (สคริปต์ setup) และ 008b (คู่มือ + เพื่อนทดลอง) ตามที่เจ้าของอนุมัติ 2026-12-17 ทำ 008a ก่อน เพราะคู่มือ 008b อ้างคำสั่งของสคริปต์ (เจ้าของให้ทำ 008a ก่อน 007b เพื่อลองใช้ 2026-12-17)

- [x] 008a: สคริปต์ setup ที่ตั้ง secret และ deploy ให้ในคำสั่งเดียว  <!-- Risk: auth -->
  - ครอบ: ตัวชี้วัดข้อ 2 (ลดขั้นที่เพื่อนต้องพิมพ์เอง), AC-16 (คำสั่งเดียวกันบนทั้งสอง OS)
  - ไฟล์: `scripts/setup.mjs` (Node ล้วน ไม่ใช้ bash ตามกติกาข้าม OS), `package.json` (script `setup`), test ของสคริปต์ใน `test/`
  - ทำ (ลำดับในสคริปต์):
    1. ตรวจ Node.js ≥ 20 และว่า login Cloudflare แล้ว (`wrangler whoami`) ถ้ายังให้บอกให้รัน `npx wrangler login` แล้วหยุด
    2. ถาม Garmin Personal API key แบบไม่แสดงตัวอักษร แล้วส่งให้ `wrangler secret put GARMIN_PERSONAL_API_KEY` ทาง stdin
    3. สุ่ม `OWNER_PASSWORD` ด้วย `crypto` (ตัวพิมพ์เล็ก + ตัวเลข 20 ตัว แบ่งกลุ่มละ 4 ด้วยขีด เช่น `k7mq-2xpa-9rtd-h4wn-c8ve` ประมาณ 100 บิต พิมพ์บนมือถือได้ง่าย) แล้วตั้งพร้อม `SESSION_EPOCH` ทาง stdin เหมือนข้อ 2
    4. แสดงรหัสที่สุ่มได้บนจอครั้งเดียวในบล็อกแยก พร้อมคำเตือน "อย่าก็อปส่วนนี้ให้ใคร" เฉพาะเมื่อ `process.stdout.isTTY` ถ้าไม่ใช่ TTY ให้หยุดก่อนตั้ง `OWNER_PASSWORD` และบอกให้ตั้งเองด้วย `npx wrangler secret put OWNER_PASSWORD`
    5. `wrangler deploy` แล้วแสดง URL ของ `/mcp` ที่ต้องเอาไปใส่ใน Claude / ChatGPT
  - ตัดสินแล้ว (ก): สคริปต์สุ่มรหัสและแสดงบนจอครั้งเดียว เจ้าของยกเว้นกติกา "ห้าม print `OWNER_PASSWORD`" ให้เฉพาะกรณีนี้ (2026-12-17 ดูแถวกติกาใน `AGENTS.md`) ขีดคั่นเป็นส่วนหนึ่งของรหัส (เก็บและพิมพ์ตามที่แสดงทุกตัว) และไม่แก้ `src/worker/login.ts` (เจ้าของเลือก 2026-12-17)
  - เรื่องที่ต้องถามเจ้าของก่อนลงมือ: (ข) ต้อง deploy ก่อนตั้ง secret ไหม (`wrangler secret put` กับ Worker ที่ยังไม่มี) ให้ทดลองบน `wrangler` เวอร์ชันใน lockfile ก่อนเลือก ห้ามเดา
  - test ที่ต้องผ่าน: (จำลองการเรียก `wrangler`) ค่า secret ไปทาง stdin เท่านั้น ไม่อยู่ใน argv, รหัสที่สุ่มได้ยาวและใช้ตัวอักษรตามที่กำหนด สองครั้งได้ค่าไม่ซ้ำกัน และค่าที่ส่งให้ `wrangler` ตรงกับที่แสดงบนจอทุกตัว (รวมขีด), เมื่อเป็น TTY รหัสออกจอครั้งเดียวเท่านั้น, เมื่อไม่ใช่ TTY รหัสไม่ออกเลยและไม่มีการตั้ง `OWNER_PASSWORD`, Garmin key ไม่ออกจอหรือ `console` เลย, ข้อความ error ทุกข้อไม่มีรหัสหรือ key, ยังไม่ login แล้วหยุดโดยไม่ตั้ง secret, `wrangler` ล้มกลางทางแล้วสคริปต์ออกด้วย exit code ไม่เป็น 0 พร้อมบอกขั้นที่ล้ม และ `npm run verify` ผ่าน
  - สถานะ (2026-12-17): โค้ดและ test เสร็จบน branch `feat/008a-setup` (ผล (ข) และการตัดสินใจดู `docs/DECISIONS.md` ส่วน task 008a) เจ้าของรัน `npm run setup` บน Windows กับบัญชีจริงแล้ว login connector ใหม่จนเรียก tool ได้ (L5, เจ้าของยืนยัน 2026-12-17)
  - เสร็จเมื่อ: test ผ่าน และเจ้าของรัน `npm run setup` บน Windows กับบัญชีของตัวเองแล้ว login connector ใหม่ด้วยรหัสใหม่จนเรียก tool ได้ (สคริปต์จะเปลี่ยน `OWNER_PASSWORD` และอาจเปลี่ยน `SESSION_EPOCH` ของ server เดิม, deploy ทับต้องได้ "ยืนยัน" ก่อน) ฝั่ง macOS ตรวจโดยเพื่อนใน 008b

- [ ] 008b: คู่มือ deploy สำหรับเพื่อน + เพื่อนทดลอง  <!-- Risk: none -->
  - ขึ้นกับ: 008a
  - ครอบ: ตัวชี้วัดข้อ 2, AC-16, AC-18 (ฝั่ง macOS), PDPA (เส้นทางข้อมูล, วิธีลบ)
  - ไฟล์: `README.md` (หัวข้อ "ใช้บนมือถือหรือ ChatGPT (self-host)" ภาษาไทยและอังกฤษ), ปุ่ม Deploy ถ้า Spike ผ่าน
  - คู่มือแยกคำสั่ง **Windows (PowerShell)** กับ **macOS (Terminal)** ในขั้นที่ต่างกัน:
    - ติดตั้ง Node.js LTS: `winget` / ตัวติดตั้งจาก nodejs.org
    - วิธีแก้เมื่อ PowerShell บล็อก `npx` / `npm` ("running scripts is disabled"): ใช้ `npx.cmd` / `npm.cmd`
    - คัดลอก `.dev.vars.example` (`Copy-Item` / `cp`) เฉพาะส่วนทดลองบนเครื่องด้วย `wrangler dev`
  - คำสั่งที่เหมือนกันบนทั้งสอง OS (`npm ci`, `npx wrangler login`, `npm run setup` จาก 008a) เขียนครั้งเดียว และมีทางสำรองแบบทำมือ (`npx wrangler secret put`, `npx wrangler deploy`) กรณีสคริปต์ใช้ไม่ได้
  - ใส่เรื่องที่พบใน 007 (`qa.md` ข้อ 1–2): ตั้ง subdomain `workers.dev` ก่อน deploy และรอ HTTPS หลายนาทีหลัง deploy ครั้งแรก
  - test ที่ต้องผ่าน: เพื่อนคนแรกทำตามคู่มือจนเรียก tool ได้ จับเวลา และจดคำถามที่ถูกถาม และเพื่อนที่ใช้ Mac ติดตั้ง `.mcpb` แล้วเรียก `garmin_get_profile` ได้ (AC-18)
  - เสร็จเมื่อ: แก้คู่มือตามคำถามของเพื่อนคนแรก แล้วเพื่อนคนที่สองทำได้โดยไม่ต้องถาม โดยต้องมีคนใช้ Windows 1 คน และ macOS 1 คน
  - สถานะ (2026-12-17): คู่มือเสร็จบน branch `feat/008b-guide` (README หัวข้อ self-host ไทย/อังกฤษ, หัวข้อข้อมูลไปที่ไหนและวิธีลบ) พร้อมแก้ด่าน Node เป็น ≥ 22.12 และข้อความ error เรื่อง key ให้ใช้ได้ทั้ง `.mcpb` และ self-host (เจ้าของให้ทำตามที่แนะนำ, ดู `docs/DECISIONS.md` ส่วน task 008b) ไม่ใส่ปุ่ม Deploy **รอ:** push ขึ้น GitHub (ต้องได้ "ยืนยัน") แล้วเพื่อน Windows 1 คน + macOS 1 คนทดลองตามใบจดผลใน `qa.md` หัวข้อ task 008b
