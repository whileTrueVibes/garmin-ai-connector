# Architecture Decision Records

## ADR-002: Self-host บน Cloudflare — Worker ตัวเดียวใน repo เดิม, login ด้วยรหัสผ่านเจ้าของ

- **สถานะ:** Accepted (เจ้าของอนุมัติแผน 2026-12-17 และอนุมัติการปรับตามผล Spike 002 วันเดียวกัน)
- **วันที่:** 2026-12-17
- **ผู้ตัดสินใจ:** เจ้าของโปรเจกต์

**บริบท:** ทำระดับ 2 ของ ADR-001 (self-host) เพื่อใช้บนมือถือและ ChatGPT และให้เพื่อนทดลอง

**การตัดสินใจ (เจ้าของเลือกเมื่อ 2026-12-17):**

1. **ใส่ใน repo เดิม** (`src/worker.ts`) ไม่สร้าง repo ใหม่ เพื่อใช้ `src/core/` และ `src/tools.ts` ร่วมกับ `.mcpb`
2. **Single-tenant:** server 1 ตัวต่อเจ้าของ 1 คน เพื่อนแต่ละคน deploy ของตัวเอง เพื่อไม่ถือ key และข้อมูลของคนอื่น ตามเงื่อนไข Personal API
3. **Login ด้วยรหัสผ่านเจ้าของ** (Worker secret ≥ 16 ตัวอักษร) ห่อด้วย OAuth 2.1 ของ `@cloudflare/workers-oauth-provider` (รองรับ DCR และ CIMD)
4. **MVP ต้องใช้ได้กับ Claude และ ChatGPT**
5. **ย้ายเป็น MCP SDK v2** เพราะ `createMcpHandler` ของ `agents` รับเฉพาะ v2 และ `McpAgent` (v1) deprecated แล้ว
6. **ไม่ทำ `DESIGN.md`** เพราะมี UI หน้าเดียวคือหน้า login ของระบบ

**ทางที่ตัดทิ้ง:**

- repo ใหม่: โค้ดซ้ำสองชุด
- GitHub login / Cloudflare Access: เพื่อนต้องตั้งค่าเพิ่ม
- Worker 2 ตัว: deploy ยากขึ้น
- server กลาง: ดู ADR-001 ทางเลือก D/E

**ข้อจำกัดที่ยอมรับ:**

- Rate limit ของหน้า login นับแยกตาม location ของ Cloudflare จึงชดเชยด้วยรหัสยาว ≥ 16 ตัวอักษร
- Workers Free มีเพดาน CPU 10 ms ต่อ request (ต้องวัดใน Spike)

**เส้นทางไป Starter (ถ้าอนาคตสมัคร Garmin Connect Developer Program แบบ Business):**

| ส่วน                                                                | ใช้ต่อได้    | ต้องเปลี่ยน                                                                                                                                          |
| ------------------------------------------------------------------ | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Worker, `createMcpHandler`, OAuth ฝั่ง AI (`workers-oauth-provider`) | ✅        | –                                                                                                                                                 |
| นิยาม tool (ชื่อ, input schema)                                       | ✅ ส่วนใหญ่ | –                                                                                                                                                 |
| Login                                                              | –         | จากรหัสผ่านเจ้าของ เป็นบัญชีผู้ใช้จริง (เช่น login ด้วยอีเมลหรือ Google)                                                                                        |
| ทางรับข้อมูล Garmin                                                   | –         | จาก Personal API key แบบ pull เป็น Garmin OAuth 2.0 (PKCE) รายผู้ใช้ และ Starter เป็นแบบ **push-only** ต้องรับ webhook แล้วเก็บข้อมูลลงฐานข้อมูล (เช่น D1)      |
| Garmin client และการย่อ JSON                                        | บางส่วน    | รูปแบบข้อมูลของ Health/Activity API ต่างจาก Personal API ต้องเขียนตัวแปลงใหม่                                                                             |
| ความรับผิดชอบ                                                        | –         | multi-tenant (ทุก query ผูก userId), เก็บ token Garmin แบบเข้ารหัส, privacy policy, PDPA (ข้อมูลสุขภาพ มาตรา 26), DPA กับผู้ให้บริการ และอาจต้องใช้ Workers Paid |

ดังนั้น **ย้ายได้ แต่ไม่ใช่แค่ปรับเล็กน้อย** ชั้นที่ใช้ต่อได้คือชั้น MCP และ OAuth ฝั่ง AI ส่วนทางรับข้อมูลจาก Garmin และระบบผู้ใช้ต้องทำใหม่ รอบนี้จะไม่สร้างโครงเผื่อไว้ล่วงหน้า (YAGNI) แต่ props ของ OAuth จะเป็น object ซึ่งเพิ่ม `userId` ได้ภายหลังโดยไม่กระทบโค้ดเดิม

**ผล Spike (task 002, 2026-12-17):** ทดลองใน `spike/` (ไม่ commit) ด้วย `@modelcontextprotocol/server@2.5.0`, `@cloudflare/workers-oauth-provider@1.4.2`, `wrangler@4.172.1` และ MCP Inspector 2.18.0 ทุกตัวตรวจ OSV แล้วไม่พบช่องโหว่

| ข้อ  | คำถาม                                                        | ผล                                                                                                                                                                                                                           | หลักฐาน                                                                |
| --- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 1   | `OAuthProvider` แบบ Worker เดียวใช้กับ `createMcpHandler` ได้ไหม | **ได้** เอกสารระบุว่ายังรองรับเต็มที่ ห่อด้วย `apiHandler.fetch(req, env, ctx)` → `mcp.fetch(req, { authInfo })`                                                                                                                       | L4: สคริปต์ทำ DCR → PKCE → login → token → `tools/call` ผ่าน             |
| 2   | metadata มี DCR, CIMD, S256, `iss` ไหม                        | **มีครบ**: `registration_endpoint`, `client_id_metadata_document_supported: true`, `code_challenge_methods_supported: ["S256"]` (อย่างเดียว), `authorization_response_iss_parameter_supported: true` และ redirect ส่ง `iss` จริง  | L4: curl metadata + redirect                                          |
| 3   | MCP Inspector ทำ OAuth จนเรียก `ping` ได้                      | **ได้** Inspector ลงทะเบียนเองผ่าน DCR, login ด้วยรหัส, เรียก `ping` ได้ "pong"                                                                                                                                                     | L4: Inspector 2.18.0 ใน browser บน `wrangler dev`                     |
| 4   | SDK v2 มี stdio และย้าย `registerTool` อย่างไร                  | **มี** `StdioServerTransport` และ `serveStdio(factory)` ใน `@modelcontextprotocol/server/stdio` v2 ยังรับ `inputSchema` แบบ raw shape tool จริงทั้ง 12 ตัวจาก `src/tools.ts` ลงทะเบียนและทำงานบน v2 ได้โดยไม่แก้โค้ด (ต่างแค่ type/import) | L4 ตอนรัน; typecheck หลังย้ายยังไม่ได้ทำ (task 003)                         |
| 5   | CPU ต่อ request เทียบเพดาน 10 ms                               | **ยังไม่รู้ค่าจริง** บนเครื่อง: `/mcp` ทั้ง request (รวมตรวจ token) ใช้เวลารวม 3–7 ms, แปลงข้อมูลหัวใจจำลอง 5,760 จุด (~110 KB) ใช้ ~2 ms                                                                                                    | L3: wrangler dev วัดได้แค่เวลารวม ต้องวัด CPU จริงจาก dashboard ใน task 007 |
| 6   | Rate Limiting binding ใช้บน Free ได้ไหม                        | **ใช้ได้บนเครื่อง** (5 ครั้งต่อ 60 วิ แล้วได้ 429) แต่เอกสารไม่ได้ระบุเรื่อง plan; นับแยกตาม location และเป็นค่าประมาณ                                                                                                                          | L4 local; บน Free ยังไม่ได้ตรวจ (task 007)                               |
| 7   | ปุ่ม Deploy to Cloudflare ถาม secret ได้ไหม                     | **ได้บางส่วน**: clone repo ไปบัญชี GitHub/GitLab ของผู้ใช้, สร้าง KV ให้เอง, secret อ่านจาก `.dev.vars.example` แต่เอกสารไม่ได้บอกชัดว่าถามค่าระหว่าง setup และ **ไม่ได้ให้แก้ `vars`**                                                           | L2: เอกสาร developers.cloudflare.com/workers/platform/deploy-buttons  |
| 8   | ทดสอบ Worker ด้วยอะไร                                         | Cloudflare แนะนำ **`@cloudflare/vitest-plugin`** (รัน test ใน workerd + Miniflare KV, import `cloudflare:workers` ได้) แทน `vitest-pool-workers` ตัวเก่า; ต้องขออนุมัติ dependency ใน task 004                                       | L2: เอกสาร testing/vitest-integration                                 |

**สิ่งที่เจอเพิ่มและผลต่อแผน (เจ้าของอนุมัติแล้ว 2026-12-17):**

- **ตัด `agents` และ `hono` ออกจากแผน**: SDK v2 มี `createMcpHandler` สำหรับ Workers ในตัว และหน้า login ใช้ template string + escape ได้ เหลือ dependency ใหม่แค่ `@modelcontextprotocol/server`, `@cloudflare/workers-oauth-provider`, `wrangler` (dev) และ `@cloudflare/vitest-plugin` (dev)
- **`OAuthProvider` ต้องรู้ URL สาธารณะของ server ตั้งแต่ตอนสร้าง** (`resourceMetadata.resource`) แต่ละคนมี URL ต่างกัน และปุ่ม Deploy ไม่ให้แก้ `vars` → task 004 ควรสร้าง provider ตอน request แรก จาก origin ของ request หลังตรวจ hostname กับรายการที่อนุญาต (`*.workers.dev` หรือ var `ALLOWED_HOSTNAME`) แทนการให้ผู้ใช้กรอก URL
- ต้องเปิด compatibility flag `global_fetch_strictly_public` เพื่อรองรับ CIMD (ChatGPT ใช้) ไม่ต้องใช้ `nodejs_compat`
- library ใส่ `X-Frame-Options: DENY` และ CSP `frame-ancestors 'none'` ให้หน้า consent เอง, ชื่อ client จาก DCR ที่มี `<script>` ถูก escape (ตรวจแล้ว L4)
- client ปัจจุบัน (Inspector) ใช้โปรโตคอลรุ่น 2025 → SDK ตอบแบบ stateless legacy ได้ (`era=legacy`) ไม่ต้องตั้งค่าเพิ่ม
- ข้อความ error ของ tool ยังพูดถึง "extension settings" ซึ่งไม่ตรงกับ Worker ต้องปรับข้อความตามรูปแบบใน task 004

**การตัดสินใจระหว่าง task 004 (เจ้าของเลือก 2026-12-17):**

| เรื่อง                                                 | ทางที่เลือก                                                                                               | เหตุผล                                                                                                                                                                   |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| เกณฑ์ "เสร็จ" ของ 004 ที่ให้ใช้ MCP Inspector + key จริง    | ย้ายไปเป็นเกณฑ์ของ task 005                                                                               | Inspector ต้องผ่านหน้า login ซึ่งทำใน 005; 004 พิสูจน์ด้วย test ที่ได้ token จริงจาก library (L4) แทน                                                                                |
| AC-20 "บอกในผลลัพธ์ว่าใช้ UTC"                           | เพิ่ม `todayNote` ใน `ToolContext` (`src/tools.ts`) ต่อข้อความ 1 บล็อกท้ายผลลัพธ์ของทุก tool เมื่อใช้ UTC          | ตรงตาม AC; `.mcpb` ไม่ส่ง note จึงไม่เปลี่ยน                                                                                                                                  |
| ข้อความ error เรื่อง key ที่ยังเขียนว่า "extension settings" | ใช้ข้อความเดิมของ `.mcpb` ไปก่อน แล้วค่อยปรับตอนทำคู่มือ (task 008b)                                             | ตรงกับ AC-03 / AC-13 ตามตัวอักษร และไม่ต้องแก้ `src/core/`                                                                                                                    |
| ชื่อ field time zone ในโปรไฟล์ Garmin                   | หา key ชื่อ `timeZone` / `time_zone` ในโปรไฟล์ลึกไม่เกิน 2 ชั้น และรับเฉพาะค่าที่ `Intl` รู้จัก                       | Garmin ไม่ได้ระบุชื่อ field ไว้ในเอกสารหรือใน repo Python ทางการ (L1) **ยืนยันแล้วใน task 005: key จริงคืน `timeZone` ชั้นบนสุด (L5)** ถ้าไม่เจอ ระบบจะใช้ `TIMEZONE` หรือ UTC พร้อมหมายเหตุ |
| `SESSION_EPOCH` ไม่ได้ตั้ง                               | `/mcp` ตอบ 401 ทุกครั้ง (ปิดไว้ก่อน)                                                                         | ไม่มีค่าสำรองในโค้ดสำหรับความลับ                                                                                                                                              |
| hostname ที่อนุญาต                                      | `*.workers.dev`, var `ALLOWED_HOSTNAME`, และ localhost (สำหรับ `wrangler dev`) host อื่นได้ 404            | `OAuthProvider` ไม่มี option นี้ และ `validateHostHeader` ของ SDK รับเฉพาะชื่อตรงตัว จึงเขียนเช็คเองใน `src/worker/app.ts`                                                         |
| โครงไฟล์ Worker                                       | `src/worker.ts` export แค่ `default` ส่วนโค้ดอยู่ใน `src/worker/app.ts`                                     | workerd ถือทุก named export ของ main module เป็น entrypoint และไม่ยอมรับค่าที่ไม่ใช่ handler (เจอตอนรัน `wrangler dev`) มี test กันไว้                                                |
| types ของ Workers                                    | สร้างด้วย `wrangler types --include-env=false` ตอน `typecheck` (ไม่ commit) และแยก `tsconfig.worker.json` | ไม่ต้องเพิ่ม dependency `@cloudflare/workers-types` และ types ของ Workers ชนกับ `@types/node`                                                                                |

**การตัดสินใจระหว่าง task 005 (เจ้าของอนุมัติ 2026-12-17):**

| เรื่อง                                                                                                 | ทางที่เลือก                                                                                                                                                      | เหตุผล                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| นับ rate limit ของหน้า login                                                                           | นับทุกครั้งที่กด "อนุญาต" ก่อนตรวจรหัส (ไม่ใช่นับเฉพาะครั้งที่ผิด)                                                                                                             | binding ของ Cloudflare เช็กโควตาได้เฉพาะตอนนับเพิ่ม ถ้านับเฉพาะครั้งผิดต้องตรวจรหัสก่อน ซึ่งขัดกับ AC-09 "ไม่ตรวจรหัสจนกว่าจะพ้นช่วงนั้น"; ผลข้างเคียง: เจ้าของเองก็ login ได้ไม่เกิน 5 ครั้งต่อนาทีต่อ IP                                                            |
| ไม่มี binding `LOGIN_LIMITER`                                                                          | ไม่ให้ login และแสดงหน้า "ยังตั้งค่าไม่ครบ" (503)                                                                                                                     | ปิดไว้ก่อน ไม่ปล่อยให้เดารหัสได้ไม่จำกัด                                                                                                                                                                                                    |
| ไม่ได้ตั้ง `SESSION_EPOCH`                                                                               | หน้า "ยังตั้งค่าไม่ครบ" บอกชื่อค่าที่ขาดด้วย (ไม่บอกค่า)                                                                                                                    | ถ้าออก code ตอนไม่มีค่านี้ `/mcp` จะตอบ 401 ทุกครั้งอยู่ดี เกินตัวอักษรของ AC-02 เล็กน้อย                                                                                                                                                          |
| รหัสผิดแล้วลองใหม่ในหน้าเดิม                                                                               | ตรวจรหัสก่อนเรียก `approveConsent` (ซึ่งใช้ handle ได้ครั้งเดียว) และแสดงหน้าเดิมด้วย handle เดิม                                                                           | ผู้ใช้พิมพ์ผิดแล้วไม่ต้องเริ่มเชื่อมต่อใหม่จากแอป AI; handle ยังผูกกับ cookie ของเบราว์เซอร์นั้นตามเดิม                                                                                                                                                  |
| แก้ `src/core/` นอกแผน (เจอตอนทดสอบด้วย key จริง)                                                       | `token.ts` และ `client.ts` เรียก `fetch` ผ่าน arrow function แทนการเก็บ `fetch` ไว้เป็น field แล้วเรียกเป็น method, พร้อม test ที่ใช้ fetch ปลอมซึ่งตรวจ `this` แบบ Workers | workerd โยน "Illegal invocation" เมื่อเรียก `fetch` เป็น method ทำให้ Worker เรียก Garmin ไม่ได้เลย (ยืนยันใน workerd, L4) test เดิมใส่ fetch ปลอมทุกครั้งจึงไม่เจอ; ข้อความ error "Check your internet connection" ชี้ผิดทางในกรณีนี้ ให้ task 006 พิจารณา |
| **ผลทบทวน security ของ Worker (task 006, ASVS 5.0.0 L2 สำหรับ `auth`/`pii`, เจ้าของอนุมัติ 2026-12-17):** |

| หัวข้อ                                                              | ผล                                                                                                                                                                                       | หลักฐาน                                                                                                           |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| ทุกประตูของ Worker (8.2.1, 8.3.1)                                   | `/mcp` และ path ย่อยต้องมี token (401), path สาธารณะมีแค่ของขั้นตอน OAuth, path อื่นทั้งหมด 404, `OPTIONS` ได้แค่ preflight ว่าง (204) จาก library, ไม่มี request ไหนถึง Garmin                           | L4: `test/worker/gates.test.ts` ยิง 7 method × 39 path; พิสูจน์แล้วว่าแดงเมื่อเพิ่ม route `/debug` เปล่า                    |
| client ที่ลงทะเบียนผ่าน DCR แต่ไม่ได้ login                              | `/mcp` ได้ 401 แม้ใช้ `client_id`/`client_secret` เป็น Bearer                                                                                                                                | L4: `gates.test.ts`                                                                                              |
| Open redirect (3.7.2)                                             | `redirect_uri` ที่ไม่ได้ลงทะเบียน → หน้า 400 ไม่ redirect และไม่ออก code                                                                                                                         | L4: `login.test.ts` พิสูจน์แล้วว่าแดงเมื่อแก้โค้ดให้ redirect ตาม query                                                    |
| Security headers ของหน้า HTML (3.4.x)                              | เพิ่ม CSP `default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'` และ `X-Content-Type-Options: nosniff` ไม่ใส่ `form-action` เพราะจะบล็อก redirect กลับแอป AI | L4: `login.test.ts` ตรวจทั้งหน้า login, หน้าตั้งค่าไม่ครบ และหน้า error; HSTS ของ `workers.dev` ตรวจตอน deploy (task 007) |
| บันทึกเหตุการณ์ login (16.3.1)                                        | log JSON 1 บรรทัดต่อครั้ง: `wrong_password`, `rate_limited`, `approved` ไม่มีรหัส, IP หรือ token                                                                                                 | L4: `login.test.ts` และ test AC-12 เดิมยังผ่าน                                                                      |
| อายุ token และ client (7.3.x)                                      | ค่าเริ่มต้นของ library ตรงกับ spec: access 1 ชม., refresh 30 วัน, client จาก DCR 90 วัน และ `SESSION_EPOCH` ตัดทุกการเชื่อมต่อ                                                                       | L2: `DEFAULT_*_TTL` ใน `workers-oauth-provider` 1.4.2; L4: test AC-10/AC-11 เดิม                                  |
| SSRF ไป Garmin (1.3.6)                                            | base URL เขียนตายตัว `activity_id` เป็นจำนวนเต็มบวก; CIMD fetch จำกัดเป็น internet สาธารณะด้วย `global_fetch_strictly_public`                                                                   | L2: `src/core/client.ts`, `src/tools.ts`, `wrangler.jsonc`                                                       |
| dependency (15.2.1)                                               | ที่รันจริง: `npm audit --omit=dev` 0, OSV 5/5 ไม่พบ; dev: 3 high / 3 low ทั้งหมดผ่าน `@anthropic-ai/mcpb` (ดูความเสี่ยงด้านล่าง)                                                                      | L4: รัน 2026-12-17 (audit ผ่าน registry.npmjs.org เพราะ npmmirror ไม่มี audit endpoint)                              |
| ความลับใน repo (13.3.1)                                            | ประวัติ git สะอาด; ในโฟลเดอร์ทำงานเจอแค่ไฟล์ที่ ignore (`.wrangler/state`, `spike/`)                                                                                                            | L4: gitleaks 8.30.1 `detect` และ `dir`                                                                           |
| ข้อความ "Check your internet connection" ตอน fetch พัง (ค้างจาก 005) | ไม่ใช่ปัญหา security (ไม่เผยข้อมูลภายใน) ให้ปรับถ้อยคำพร้อมข้อความ error อื่นใน task 008b                                                                                                             | L2                                                                                                               |

ความเสี่ยงที่เจ้าของยอมรับ:

| ความเสี่ยง                                                                                       | เหตุผลที่ยอมรับ / มาตรการชดเชย                                                                                                                    | ทบทวนเมื่อ                                                  |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| ไม่มี MFA (ASVS 6.3.3)                                                                           | server มีเจ้าของคนเดียว, รหัส ≥ 16 ตัวอักษร, rate limit 5 ครั้ง/60 วิ/IP, หน้ายินยอมบอกปลายทางของสิทธิ์, `SESSION_EPOCH` ตัดทุกการเชื่อมต่อ                      | ถ้าไปทาง Starter (หลายผู้ใช้) ตาม ADR-002                     |
| ไม่เทียบรหัสกับรายการรหัสที่เคยรั่ว (ASVS 6.2.12)                                                       | รหัสตั้งโดยเจ้าของเป็น secret ไม่มีหน้าสมัครหรือเปลี่ยนรหัส; สคริปต์ setup (008a) สุ่มรหัส ~100 บิตให้ และแสดงครั้งเดียว (เจ้าของยกเว้นกติกา "ห้าม print" ให้ 2026-12-17) | task 008a / 008b                                          |
| คนแปลกหน้ายิง `/register` หรือ `GET /authorize` จนเกินโควตาเขียน KV ของแพ็กฟรี (1,000 ครั้ง/วัน)         | ผลคือเจ้าของ login ไม่ได้ในวันนั้น แต่ข้อมูลไม่หลุด; ทางแก้ถ้าเกิดจริง: เพิ่ม rate limit binding ให้สองเส้นทางนี้ หรือ Workers Paid                                  | เมื่อเจอใน Cloudflare dashboard (task 007 และช่วงใช้งาน 7 วัน) |
| ช่องโหว่ใน dev tool `@anthropic-ai/mcpb` (`zod` 3 ใช้หน่วยความจำมาก, `tmp` symlink/path traversal) | ใช้แค่บนเครื่องผู้พัฒนาตอนแพ็ก `.mcpb` ไม่อยู่ใน Worker หรือในไฟล์ `.mcpb` (bundle ใช้ `zod` 4.6.7 ของโปรเจกต์) และยังไม่มีเวอร์ชันที่แก้                            | 2027-03-17 (90 วัน) หรือเมื่อ `mcpb` ออกเวอร์ชันใหม่             |

**ผล deploy จริง (task 007, 2026-12-17):**

- **CPU เกินเพดาน Free:** `wrangler tail` วัด `/mcp` ที่เรียก tool สำเร็จ 13 ครั้งได้ CPU 7–24 ms (median 18 ms) เกิน 10 ms 11 ครั้ง ยังไม่มี error 1102 แต่เอกสาร Cloudflare ระบุว่าถ้าเกินสม่ำเสมอจะถูกตัด ผล Spike ข้อ 5 จึงประเมินต่ำไป (วัดได้แค่เวลารวม) **เจ้าของเลือก (2026-12-17):** เพิ่มงาน 007b ลด CPU ก่อน task 008 แทนการรอดู 7 วัน หรือแนะนำ Workers Paid ($5/เดือน) เพราะเพื่อนจะ deploy บนแพ็กฟรี ส่วน Workers Paid เก็บไว้เป็นทางสำรองในคู่มือ
- **ผล task 007b (2026-12-17):** profile แล้วพบว่าสมมติฐานเดิม (สร้าง server ทุก request) ผิด ต้นเหตุคืองานครั้งแรกของ isolate ใหม่ (`Intl` ครั้งแรก, MCP SDK + zod ครั้งแรก) เจ้าของเลือก "แผน A": ย้ายไปทำใน global scope ด้วย `warmUp()` หลัง deploy CPU median ของ `/mcp` 18 → 8.5 ms (10 ครั้ง, ไม่มี `exceededCpu`) ทางที่ลองแล้วไม่ใช้: อุ่น WebCrypto ด้วย key หลอก (ไม่ลด); ทางที่ไม่ได้ทำ: ย่อ JSON, Workers Paid (เก็บเป็นทางสำรองถ้าช่วงใช้งาน 7 วันเจอ error 1102)
- **`http://` บนโดเมนสาธารณะทำให้ Worker พัง (error 1101):** `OAuthProvider` ไม่ยอมสร้างด้วย origin `http` ที่ไม่ใช่ loopback แก้ให้ตอบ 404 (เจ้าของให้แก้ใน task 007)
- **KV และ `wrangler.jsonc`:** ไม่ใส่ id ของ KV ใน repo ให้ `wrangler deploy` สร้างและใช้ของเดิมต่อเอง (`inherited`) เพื่อให้ไฟล์เดียวกันใช้ได้กับเพื่อนทุกคน

**การตัดสินใจระหว่าง task 008a (เจ้าของอนุมัติแผน 2026-12-17):**

| เรื่อง                            | ทางที่เลือก                                                                            | เหตุผล / หลักฐาน                                                                                                                                                                                                             |
| ------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (ข) ต้อง deploy ก่อนตั้ง secret ไหม | **ไม่ต้อง** ตั้ง secret ก่อนแล้วค่อย `wrangler deploy`                                     | wrangler 4.172.1: `secret put` กับ Worker ที่ยังไม่มี (API ตอบ 10007) จะสร้าง Worker เปล่าให้เองแล้วตั้ง secret ต่อ (ตอบ yes อัตโนมัติเมื่อไม่ใช่ TTY) L4 กับ API จำลองบนเครื่อง; กับ Cloudflare จริงยังไม่ได้ลอง; ลำดับนี้ไม่มีช่วงที่ server จริงเปิดโดยไม่มีรหัส |
| ลำดับ secret                     | key → `SESSION_EPOCH` (สุ่มใหม่ทุกครั้ง) → `OWNER_PASSWORD` → แสดงรหัส → deploy            | ถ้าตั้งรหัสล้ม จะไม่มีรหัสที่แสดงแต่ไม่ได้ตั้ง; epoch ใหม่ตัด connector เดิมทุกตัวพร้อมรหัสใหม่                                                                                                                                                   |
| เรียก wrangler อย่างไร            | `node node_modules/wrangler/bin/wrangler.js` ไม่ผ่าน shell                            | `npx.cmd` บน Windows ต้องใช้ shell (Node ≥ 20.12 ไม่ยอม spawn `.cmd` ตรงๆ); ไม่มีค่าลับใน argv                                                                                                                                    |
| หา URL หลัง deploy               | อ่าน `targets` จากไฟล์ `WRANGLER_OUTPUT_FILE_PATH` และให้ deploy ต่อกับ terminal ตรงๆ    | ถ้าดัก stdout ของ deploy wrangler จะถือว่าไม่ใช่ interactive และไม่ถามคำถามที่จำเป็น (เช่นตั้ง subdomain)                                                                                                                               |
| ไม่ใช่ TTY                        | ตั้งแค่ key แล้วหยุด (exit 1) บอกคำสั่งตั้ง `OWNER_PASSWORD`, `SESSION_EPOCH` และ deploy เอง | ตาม tasks.md ข้อ 4                                                                                                                                                                                                          |

**การตัดสินใจระหว่าง task 008b (เจ้าของให้ใช้ตัวเลือกที่แนะนำ 2026-12-17):**

| เรื่อง                             | ทางที่เลือก                                                                                                                                                                  | เหตุผล / หลักฐาน                                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| แจกโค้ดให้เพื่อน                     | GitHub repo สาธารณะ `whileTrueVibes/garmin-ai-connector` คู่มือใช้ Download ZIP (ไม่ต้องมี git) หรือ `git clone`                                                                  | เจ้าของสร้าง repo แล้ว                                                                                     |
| เวอร์ชัน Node.js ขั้นต่ำ              | `scripts/setup.mjs`, `package.json` และ lockfile เปลี่ยนจาก ≥ 20 เป็น ≥ 22.12 (`.mcpb` ยังเป็น ≥ 20 เพราะใช้ Node ของ Claude Desktop ไม่ใช้ wrangler)                             | L4: `engines` ของ wrangler 4.172.1 คือ `>=22.12.0` สคริปต์เดิมปล่อย Node 20–22.11 ผ่านแล้วไปพังตอนเรียก wrangler |
| ข้อความ error เรื่อง key และเครือข่าย | ข้อความเดียวใช้ได้ทั้งสองแบบ: บอกทั้ง "extension settings (Claude Desktop)" และ "GARMIN_PERSONAL_API_KEY secret (self-hosted server)"; ข้อความ fetch พังเลิกบอกให้ตรวจอินเทอร์เน็ตของผู้ใช้ | ไม่ต้องแยกโค้ดตามรูปแบบ, ประโยคแรกยังเหมือนเดิมตาม AC-03 / AC-13 (ปิดเรื่องค้างจาก task 004 และ 005)               |
| ปุ่ม Deploy to Cloudflare          | ไม่ใส่ ใช้ `npm run setup` ทางเดียว                                                                                                                                           | ผล Spike ข้อ 7 ทำได้บางส่วน ถาม secret ไม่ชัด ตาม spec "สิ่งที่ไม่ทำในรอบนี้"                                       |

## ADR-001: รูปแบบการแจกจ่าย — "แจกโค้ด ไม่ให้บริการ" แบบ 2 ระดับ

- **สถานะ:** Accepted
- **วันที่:** 2026-12-16
- **ผู้ตัดสินใจ:** เจ้าของโปรเจกต์

### 1. โจทย์

ให้ผู้ใช้แต่ละคนนำข้อมูล Garmin ของตัวเองเข้าไปใช้กับ AI หลายเจ้า (Claude, ChatGPT, Gemini และอื่นๆ) ได้ทั้งบน desktop และ mobile โดยใช้ **Garmin Connect Personal API key ของตัวเอง** และ **ผู้พัฒนาไม่ต้องถือหรือรับผิดชอบ key และข้อมูลของผู้ใช้**
ขอ Garmin API
https://connect.garmin.com/app/settings/personalApiToken

### 2. ข้อเท็จจริงที่มีผลต่อการตัดสินใจ

**Garmin Connect Personal API**

- ผู้ใช้สร้าง key เองที่ Garmin Connect → Settings → Personal API Token ตั้งอายุได้ 30 / 90 / 180 วัน หรือ 1 ปี
- key ใช้เรียกข้อมูลตรงๆ ไม่ได้ ต้องแลกเป็น access token ก่อน (`POST /personalapitoken-service/personal-api/personal-api-key/token` + `Authorization: ApiKey <key>`) token อายุ 24 ชม. และ **ไม่มี refresh token**
- endpoint ราว 25 ตัว อ่านอย่างเดียวทั้งหมด (activities, daily summary, sleep, HRV, stress, body battery, heart rate, SpO2, VO2max, weight, hydration, nutrition, menstrual cycle, profile) เป็นแบบ pull ไม่มี webhook
- FAQ ของ Garmin ระบุว่าเป็น _personal use_ และ _"not intended for commercial applications serving multiple end users"_
- ข้อมูลสุขภาพเป็นข้อมูลอ่อนไหวตาม PDPA มาตรา 26

**การเชื่อมต่อกับ AI (ณ ธ.ค. 2026)**

- มาตรฐานกลางคือ MCP (Model Context Protocol) ทุกเจ้าหลักรองรับแล้ว
- **แอปบนมือถือของทุกเจ้าต่อได้เฉพาะ remote MCP server ที่อยู่บนอินเทอร์เน็ต** ต่อ server ในเครื่องไม่ได้
- Claude: custom connector ใช้ได้ทุก plan (Free ได้ 1 ตัว) รองรับ static Bearer header และ OAuth, connector ที่เพิ่มบน web ใช้บนมือถือได้
- ChatGPT: custom MCP ต้องใช้ OAuth เท่านั้น เอกสารทางการระบุ Business/Enterprise; Custom GPT Actions ถูกปิดแล้ว (11 ธ.ค. 2026)
- Gemini app: custom apps ต้องใช้ OAuth + Dynamic Client Registration แหล่งรองระบุว่าใช้ได้เฉพาะ US
- Claude Desktop ติดตั้ง MCP Bundle (`.mcpb`) ได้ด้วยการลากไฟล์ และ **มี Node.js มาในตัวบน macOS/Windows** ผู้ใช้จึงไม่ต้องติดตั้งอะไรเพิ่ม

### 3. ข้อจำกัดหลัก (ทำไมไม่มีทางเลือกที่ "ง่ายสุดและไม่ต้องรับผิดชอบ" พร้อมกัน)

การใช้บนมือถือต้องมี server บนอินเทอร์เน็ตที่เปิดตลอดเวลา server นั้นต้องมีเจ้าของได้แค่ 2 แบบ:

1. **ผู้ใช้เป็นเจ้าของ** → ผู้ใช้ต้องมีบัญชี hosting เอง (มีขั้นตอนเพิ่ม)
2. **ผู้พัฒนาเป็นเจ้าของ** → key และข้อมูลสุขภาพผ่านมือผู้พัฒนา (ต้องรับผิดชอบ)

### 4. ทางเลือกตามกลุ่มผู้ใช้

| #   | ทางเลือก                                                                                                       | เหมาะกับ                                  | ความง่ายสำหรับผู้ใช้                            | Desktop             | Mobile                         | ความรับผิดชอบของผู้พัฒนา                                                      |
| --- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------ | ------------------- | ------------------------------ | ------------------------------------------------------------------------ |
| A   | **`.mcpb` สำหรับ Claude Desktop** — ดาวน์โหลด ลากใส่ วาง key                                                     | ผู้ใช้ทั่วไปที่ใช้คอมพิวเตอร์                      | ง่ายมาก ไม่ต้องสมัครอะไร                       | ✅ (Claude Desktop) | ❌                             | ไม่มี — key อยู่ในเครื่องผู้ใช้                                                   |
| B   | **Template "Deploy to Cloudflare"** — ผู้ใช้ deploy server ของตัวเอง                                              | สายเทคนิค / data enthusiast ที่อยากใช้บนมือถือ | ปานกลาง ต้องสมัคร Cloudflare ครั้งเดียว ~10 นาที | ✅                  | ✅ (Claude, ChatGPT*, Gemini*) | ไม่มี — server และ key อยู่ในบัญชีผู้ใช้                                          |
| C   | **ส่งออกสรุปเป็นไฟล์** แล้วแนบในแชท                                                                                | ทุกคน ทุก AI                               | ง่าย แต่ต้องแนบเองทุกครั้ง                       | ✅                  | ✅                             | ไม่มี                                                                      |
| D   | **Server กลางที่ผู้ใช้กรอก key** (Personal API)                                                                    | —                                        | ง่ายสุด                                      | ✅                  | ✅                             | **เต็ม** — ถือ key + ข้อมูลสุขภาพ, ขัดกับ "not intended for multiple end users" |
| E   | **Proxy ส่ง key ผ่าน header ทุก request (ไม่เก็บ)**                                                                | —                                        | ง่าย                                        | ✅                  | ✅                             | **ยังมี** — key และข้อมูลผ่าน server ผู้พัฒนา, ปัญหาเงื่อนไข Garmin เหมือน D         |
| F   | **บริการกลางผ่าน Garmin Connect Developer Program (Business)** — ผู้ใช้กด "Connect Garmin" ด้วย OAuth ไม่ต้องสร้าง key | คนทั่วไปที่ใช้มือถือเป็นหลัก                      | ง่ายที่สุด                                     | ✅                  | ✅                             | **เต็ม** — PDPA, security, ต้องผ่านการอนุมัติจาก Garmin                        |

\* ขึ้นกับ plan และประเทศของผู้ใช้ (ดูหัวข้อ 8)

### 5. การตัดสินใจ

เลือก **"แจกโค้ด ไม่ให้บริการ" แบบ 2 ระดับ** — ผู้พัฒนาแจกเฉพาะซอฟต์แวร์ (open source) ผู้ใช้รันด้วย key ของตัวเองบนเครื่องหรือบัญชีของตัวเอง

1. **ระดับ 1 (ค่าเริ่มต้น, ทำก่อน): ทางเลือก A — `.mcpb` สำหรับ Claude Desktop**
2. **ระดับ 2 (ทางเลือกเสริม): ทางเลือก B — Cloudflare self-host template** สำหรับผู้ที่ต้องการใช้บนมือถือหรือกับ AI เจ้าอื่น

ไม่เลือก D และ E เพราะขัดกับเป้าหมาย "ไม่ต้องรับผิดชอบ key ของผู้ใช้" และขัดกับเงื่อนไข personal use ของ Garmin
ไม่เลือก F ในตอนนี้ เพราะเปลี่ยนโปรเจกต์จากเครื่องมือโอเพนซอร์สเป็นการให้บริการที่ต้องรับผิดชอบเต็มรูปแบบ
C เก็บไว้เป็นทางเลือกในอนาคต

### 6. เหตุผล

- **ไม่ถือ key ของใคร:** ทั้ง A และ B key อยู่ในเครื่องหรือบัญชีของผู้ใช้ ผู้พัฒนาไม่มี server ที่ข้อมูลวิ่งผ่าน จึงไม่เป็นผู้ควบคุมหรือผู้ประมวลผลข้อมูลส่วนบุคคล
- **ตรงกับเงื่อนไข Garmin:** แต่ละคนใช้ key ของตัวเองกับข้อมูลของตัวเอง ไม่มีบริการกลางที่ให้บริการผู้ใช้หลายคน
- **ง่ายสำหรับคนส่วนใหญ่ก่อน:** ระดับ 1 ไม่ต้องสมัครบัญชีใดเพิ่ม ส่วนผู้ที่ต้องการมือถือ (ซึ่งต้องมี server เสมอ) ยอมรับขั้นตอนเพิ่มได้
- **กลุ่มเป้าหมายจริงของ Personal API** คือผู้ที่เข้าไปสร้าง key เองใน Garmin settings (Garmin ระบุว่าเป็น developers, hobbyists, data enthusiasts) จึงรับขั้นตอนของระดับ 2 ได้

**ทำไม `.mcpb` ใช้ Node.js/TypeScript แทนการครอบโปรเจกต์ Python ที่มีอยู่**

- Claude Desktop มี Node.js มาในตัว bundle จึงใช้ได้ทันที เอกสาร MCPB เองแนะนำ Node.js เพื่อลดขั้นตอนติดตั้ง (server type `uv` สำหรับ Python ใหม่กว่า — manifest v0.4)
- โค้ดส่วนกลาง (Garmin client, token manager, tool definitions) เขียนด้วย `fetch` มาตรฐาน จึงนำไปใช้ซ้ำใน Cloudflare Worker (ระดับ 2) ได้โดยตรง — ดูแลโค้ดชุดเดียว
- อ้างอิงการออกแบบ tool จาก [Mason-Levyy/garmin-personal-mcp](https://github.com/Mason-Levyy/garmin-personal-mcp) (MIT, Python, stdio) และให้เครดิต ผู้ใช้ VS Code / Cursor / Claude Code ใช้โปรเจกต์นั้นได้อยู่แล้ว

### 7. ผลที่ตามมา (Trade-offs)

- ระดับ 1 ใช้ได้เฉพาะ Claude Desktop — ChatGPT, Gemini และมือถือต้องใช้ระดับ 2
- ระดับ 2 ผู้ใช้ต้องสมัคร Cloudflare และทำตามคู่มือ — ต้องมีคู่มือทีละขั้นพร้อมภาพประกอบ
- key ของ Garmin หมดอายุสูงสุดใน 1 ปี ผู้ใช้ต้องสร้างใหม่และใส่ใหม่เอง (Garmin ส่งอีเมลเตือนก่อน ~1 สัปดาห์)
- ข้อมูลสุขภาพจะถูกส่งให้ผู้ให้บริการ AI ที่ผู้ใช้เลือกเอง — ต้องระบุให้ชัดในเอกสาร
- ใช้ license แบบ "AS IS" (MIT) และไม่มี telemetry เพื่อจำกัดความรับผิดชอบ — ประเด็นกฎหมายควรให้นักกฎหมายตรวจอีกครั้ง

### 8. สิ่งที่ยังไม่ได้ยืนยัน

- ค่า `user_config` ที่ตั้ง `sensitive: true` ใน `.mcpb` ถูกเก็บใน OS keychain หรือไม่ — ต้องทดสอบจริง
- ChatGPT plan ส่วนตัว (Plus/Pro) เพิ่ม custom MCP ได้หรือไม่ และใช้บนมือถือได้หรือไม่
- Gemini custom apps ใช้ได้นอก US หรือไม่
- เงื่อนไข (Terms) ที่ผู้ใช้กดยอมรับตอนสร้าง Personal API key เรื่องการส่งข้อมูลให้บริการภายนอก
- rate limit และช่วงวันที่สูงสุดต่อ request ของ Garmin (ไม่มีในเอกสาร)
- Free tier ของ Cloudflare Workers ณ ปัจจุบัน

### 9. เมื่อไรควรทบทวน ADR นี้

- เป้าหมายเปลี่ยนเป็น "คนทั่วไปที่ใช้มือถือเป็นหลัก" → พิจารณาทางเลือก F
- Garmin เปลี่ยนเงื่อนไข Personal API
- แอป AI บนมือถือรองรับการเชื่อมต่อแบบไม่ต้องมี server กลาง

### 10. แหล่งอ้างอิง

- Garmin Personal API: https://developer.garmin.com/gc-developer-program/personal/personal-api/
- Garmin Personal API FAQ: https://developer.garmin.com/gc-developer-program/personal/personal-faq/
- Garmin Swagger: https://developer.garmin.com/gc-developer-program/personal/swagger-docs/
- Garmin Python client (Apache-2.0): https://github.com/garmin/connect-personal-api-python
- MCP Bundles (MCPB): https://github.com/modelcontextprotocol/mcpb
- Claude custom connectors: https://claude.com/docs/connectors/custom/remote-mcp
- ChatGPT custom MCP: https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt
- Custom GPT retirement: https://help.openai.com/en/articles/20001519
- Gemini connected apps OAuth: https://developers.google.com/connected-apps/mcp/oauth
- Cloudflare remote MCP: https://developers.cloudflare.com/agents/model-context-protocol/authorization/
