# แผน: 001: Self-host MCP server บน Cloudflare

ความเสี่ยงรวม: 🟡 กลาง (มีระบบ login, ข้อมูลสุขภาพผ่านระบบ และ API ภายนอก แต่ไม่มีฐานข้อมูลหรือเงิน)

## สรุปแบบภาษาบ้านๆ

- เพิ่มทางเข้าที่ 2 ให้โปรเจกต์เดิม: นอกจาก `src/stdio.ts` (ใช้กับ `.mcpb`) จะมี `src/worker.ts` (ใช้บน Cloudflare)
- ทั้งสองทางเข้าใช้ tool ชุดเดียวกัน (`src/tools.ts`) และใช้ Garmin client ชุดเดียวกัน (`src/core/`)
- ข้อมูลไหลแบบนี้:

```
AI (Claude/ChatGPT) ──OAuth token──▶ Worker /mcp ──Personal API key──▶ Garmin
         ▲                              │
         └────── หน้า login (รหัสผ่านเจ้าของ) ◀── ครั้งแรกที่เชื่อม
```

- Worker เป็นตัวเดียว ใช้ `OAuthProvider` ของ `@cloudflare/workers-oauth-provider` ห่อทั้งระบบ:
  - `/mcp` ส่งต่อให้ `createMcpHandler` ของ `@modelcontextprotocol/server` (SDK v2) เมื่อ token ถูกต้อง
  - สร้าง `OAuthProvider` ตอน request แรกของ isolate จาก origin ของ request หลังตรวจ hostname กับรายการที่อนุญาต (`*.workers.dev` หรือ var `ALLOWED_HOSTNAME`) เพราะ library ต้องรู้ URL สาธารณะตั้งแต่ตอนสร้าง และปุ่ม Deploy ไม่ให้ผู้ใช้กรอก `vars` (ผล Spike 002)
  - หน้าอื่นๆ ส่งให้ตัวจัดการหน้า login ที่เราเขียนเอง

## เวอร์ชันเล็กที่สุดที่ตอบ spec

Worker 1 ตัว, ไฟล์ใหม่ราว 3 ไฟล์ (`src/worker.ts`, `src/worker/login.ts`, `wrangler.jsonc`), แก้ `src/tools.ts` และ `src/server.ts` ให้ใช้ MCP SDK v2 และเพิ่มคู่มือใน README

**ส่วนที่ใหญ่กว่าที่คาด:** ต้องย้าย MCP SDK จาก v1 เป็น v2 เพราะ `createMcpHandler` รับเฉพาะ server จาก `@modelcontextprotocol/server` (SDK v2) ถ้าไม่ย้าย ต้องใช้ `McpAgent` ที่ deprecated แล้วและต้องใช้ Durable Objects ซึ่งแย่กว่า

## ข้อมูลและข้อกำหนด PDPA

- **ไม่มีตารางหรือ migration** มีแค่ KV namespace `OAUTH_KV` ที่ library จัดการเอง (client, grant, token และหมดอายุตาม TTL)
- **ไม่เก็บข้อมูลสุขภาพ** ข้อมูลผ่าน Worker แล้วทิ้ง
- **Garmin access token** เก็บใน memory ระดับ isolate (ตัวแปรระดับโมดูล) ไม่ลง KV ในรอบนี้ ถ้า Spike พบว่าแลก key บ่อยเกินไปจนโดน rate limit ค่อยพิจารณา cache ใน KV
- **PDPA:**
  - เจ้าของ server แต่ละคนคือผู้ควบคุมข้อมูลของตัวเอง ฐานทางกฎหมายคือเจ้าของข้อมูลใช้ข้อมูลของตัวเอง
  - ผู้ประมวลผลคือ Cloudflare และผู้ให้บริการ AI ที่เจ้าของเลือก
  - ผู้พัฒนาไม่ใช่ผู้ประมวลผล เพราะไม่มี server กลาง
  - คู่มือต้องบอกเส้นทางข้อมูล และวิธีลบ: ลบ Worker และ KV, เปลี่ยน `SESSION_EPOCH`, ลบ key ที่ Garmin
  - ไม่สร้าง `docs/DATA.md` ในรอบนี้ แต่จะใส่หัวข้อ "ข้อมูลไปที่ไหน" ใน README แทน เพราะโปรเจกต์ไม่เก็บข้อมูลเอง

## API Contract

| Endpoint                                      | Request                                                                                          | Response สำเร็จ                                                                                                                 | Error                                                            | Rate limit           |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- | -------------------- |
| `GET /.well-known/oauth-protected-resource`   | –                                                                                                | JSON metadata (`resource` = URL `/mcp`, `authorization_servers`)                                                               | –                                                                | –                    |
| `GET /.well-known/oauth-authorization-server` | –                                                                                                | JSON metadata (มี `registration_endpoint`, `client_id_metadata_document_supported`, `code_challenge_methods_supported: [S256]`) | –                                                                | –                    |
| `POST /register` (DCR)                        | JSON ตาม RFC 7591                                                                                | 201 `client_id`                                                                                                                | 400 `invalid_client_metadata`                                    | ตาม library          |
| `GET /authorize`                              | query OAuth (`client_id`, `redirect_uri`, `code_challenge`, `state`, `resource`) ตรวจโดย library | HTML หน้า login และยินยอม                                                                                                        | 400 เมื่อ request ไม่ถูกต้อง, หน้า "ตั้งค่าไม่ครบ" เมื่อไม่มี `OWNER_PASSWORD` | –                    |
| `POST /authorize`                             | form: `handle`, `password`, `decision` ตรวจด้วย Zod                                               | 302 ไปที่ `redirect_uri` ที่ลงทะเบียนไว้ พร้อม `code`                                                                                 | 200 หน้าเดิมพร้อม "รหัสผ่านไม่ถูกต้อง", 429                              | 5 ครั้งต่อ 60 วินาทีต่อ IP |
| `POST /token`                                 | `application/x-www-form-urlencoded` ตาม OAuth 2.1 + PKCE                                         | access 1 ชม., refresh 30 วัน                                                                                                    | 400 `invalid_grant`                                              | ตาม library          |
| `POST/GET /mcp`                               | `Authorization: Bearer` + JSON-RPC ของ MCP                                                       | ผลลัพธ์ tool                                                                                                                     | 401 + `WWW-Authenticate`, 401 เมื่อ epoch ไม่ตรง                    | –                    |

## จุดเข้าใช้งานและตารางสิทธิ์

| จุดเข้าใช้งาน        | บทบาทที่เรียกได้                                                                      | ข้อมูลที่แตะ / เงื่อนไข                       | รับข้อมูลอะไร                                  | ทำอะไร                             |
| ----------------- | --------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------- | ---------------------------------- |
| `/.well-known/*`  | ทุกคน                                                                              | ไม่มี                                     | –                                           | บอกที่อยู่ของ endpoint OAuth           |
| `/register`       | ทุกคน                                                                              | เขียน client ลง KV                       | metadata ของ client                         | ลงทะเบียน client (ยังเรียก tool ไม่ได้) |
| `GET /authorize`  | ทุกคน                                                                              | อ่าน client จาก KV                       | query OAuth                                 | แสดงหน้า login                      |
| `POST /authorize` | ผู้ที่รู้ `OWNER_PASSWORD`                                                              | เขียน grant ลง KV พร้อม props `{ epoch }` | password, handle, decision                  | ออก authorization code             |
| `/token`          | client ที่มี code หรือ refresh token ที่ถูกต้อง                                           | KV                                      | form OAuth                                  | ออก access และ refresh token       |
| `/mcp`            | ผู้ถือ access token ที่ถูกต้อง, ออกให้ resource นี้ และ `props.epoch === env.SESSION_EPOCH` | เรียก Garmin ด้วย key ของเจ้าของ           | JSON-RPC (input ของ tool ตรวจด้วย Zod อยู่แล้ว) | รัน tool อ่านอย่างเดียว                |

เป็น single-tenant จึงไม่มีความเสี่ยง IDOR ระหว่างผู้ใช้ ความเสี่ยงหลักคือคนนอกเข้ามาได้

## หน้าจอ

หน้าเดียวคือ `/authorize` เป็น HTML ธรรมดาที่สร้างจาก template string และ escape ทุกค่าที่มาจาก client ด้วยฟังก์ชัน `escape` ตามตัวอย่างในเอกสารของ library (ไม่ใช้ `hono`) และไม่มี JavaScript ฝั่ง client

- **ไม่ทำ `DESIGN.md`** เพราะเป็นหน้าระบบหน้าเดียว ใช้ CSS inline ไม่เกิน 30 บรรทัด จดเหตุผลไว้ใน ADR-002
- **ข้อความ (ภาษาไทยและอังกฤษ):**
  - หัวข้อ: "อนุญาตให้ {clientName} อ่านข้อมูล Garmin ของคุณ?"
  - บอกโดเมนที่จะส่ง token ไปหา
  - ช่อง "รหัสผ่านเจ้าของ server" พร้อมปุ่ม "อนุญาต" / "ปฏิเสธ"
  - เมื่อรหัสผิด: "รหัสผ่านไม่ถูกต้อง"
  - เมื่อยังตั้งค่าไม่ครบ: "ยังไม่ได้ตั้ง OWNER_PASSWORD (อย่างน้อย 16 ตัวอักษร) ดูขั้นตอนใน README"

## ความปลอดภัยและ Threat Model แบบกระชับ

Risk tags: `auth`, `pii`, `external-api` → ใช้ ASVS L2 สำหรับส่วน auth

| ภัย                                            | ทางกัน                                                                                                                                                                                            |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| คนรู้ URL แล้วเรียก tool                          | `/mcp` อยู่หลัง `OAuthProvider` มี negative test: ไม่มี token, token ปลอม, token หมดอายุ, token ผิด resource และ epoch ไม่ตรง ต้องได้ 401 ทุกกรณี                                                             |
| เดารหัสผ่าน                                     | บังคับ `OWNER_PASSWORD` ≥ 16 ตัวอักษร, Rate Limiting binding 5 ครั้งต่อ 60 วินาทีต่อ IP, เทียบรหัสด้วย `crypto.subtle.timingSafeEqual` บน SHA-256 ของทั้งสองค่า (ความยาวเท่ากันเสมอ) และข้อความ error เป็นข้อความกลาง |
| Rate limit ของ Cloudflare นับแยกตาม location   | ยอมรับได้: รหัส ≥ 16 ตัวอักษรทำให้เดาไม่ได้จริงแม้นับแยก จะจดเป็นข้อจำกัดใน ADR-002                                                                                                                            |
| CSRF บนหน้า login                              | ใช้ `beginConsent` / `approveConsent` ของ library (handle ผูกกับ request) แบบเดียวกับตัวอย่างใน docs ของ Cloudflare                                                                                     |
| Open redirect                                 | ใช้ redirect URI ที่ library ตรวจกับที่ลงทะเบียนไว้เท่านั้น ไม่รับ URL จาก form                                                                                                                               |
| XSS ผ่าน `clientName` จาก DCR                  | escape ทุกค่าจาก client ก่อนใส่ HTML + test ที่ส่ง `<script>` แล้วตรวจว่าถูก escape (ผ่านใน Spike)                                                                                                          |
| token หลุด                                     | access token 1 ชม., refresh 30 วัน และปุ่มตัดทุกการเชื่อมต่อด้วย `SESSION_EPOCH` (AC-11)                                                                                                                  |
| ความลับหรือข้อมูลสุขภาพหลุดใน log                   | ไม่เรียก `console.*` กับ request body หรือ response ของ tool มี test ที่ดัก `console` ระหว่างรัน tool แล้วตรวจว่าไม่มี key หรือ token ปรากฏ (AC-12)                                                             |
| Prompt injection จากข้อมูล Garmin (เช่นชื่อกิจกรรม) | tool อ่านอย่างเดียว ไม่มี tool ที่เขียน จึงไม่มีผลข้างเคียง ข้อนี้มีอยู่แล้วใน `.mcpb`                                                                                                                               |
| SSRF                                          | Garmin client เรียกเฉพาะ base URL ที่ hardcode และ path ที่ validate แล้ว (มีอยู่แล้ว)                                                                                                                     |

## แผนทดสอบ

- **Unit (Vitest, เดิม):** test เดิมใน `test/*.test.ts` ต้องผ่านทั้งหมดหลังย้ายไป SDK v2 ห้ามลดเงื่อนไข
- **Integration (Worker):**
  - เรียก handler ของ Worker ตรงๆ ใน Vitest ด้วย env และ KV จำลอง ครอบคลุม auth gate ทุกกรณีใน AC-10 และ AC-11, หน้า login (รหัสถูก, ผิด, ไม่ได้ตั้ง, สั้นเกิน) และ rate limit (AC-09 ด้วย binding จำลอง)
  - เครื่องมือ: `@cloudflare/vitest-plugin` (รัน test ใน workerd + KV จำลองของ Miniflare) ตามผล Spike 002 ขออนุมัติพร้อมผล OSV ตอนเริ่ม task 004
- **E2E แบบคนทำ (L5):** deploy จริง → MCP Inspector → Claude เว็บ → Claude มือถือ → ChatGPT เว็บ บันทึกผลพร้อม screenshot ลง `qa.md`
- **ไม่ทำ:** load test (ใช้คนเดียว) และ mutation test

## ADR สั้น (คัดลอกลง `docs/DECISIONS.md` เป็น ADR-002)

- **บริบท:** ต้องการ remote MCP สำหรับมือถือและ ChatGPT ตาม ADR-001 ระดับ 2 และให้เพื่อนทดสอบได้
- **ทางที่เลือก:**
  - Worker ตัวเดียวใน repo เดิม ใช้ `OAuthProvider` ร่วมกับ `createMcpHandler` (MCP SDK v2)
  - login ด้วยรหัสผ่านเจ้าของ
  - เพื่อนแต่ละคน deploy server ของตัวเอง
- **ทางที่ตัดทิ้ง:**
  - repo ใหม่: โค้ด core จะซ้ำสองชุด
  - GitHub login: เพื่อนต้องสร้าง GitHub OAuth App เพิ่ม
  - Cloudflare Access: ขั้นตอนตั้งค่ามากเกินไปสำหรับเพื่อน
  - `McpAgent`: deprecated และต้องใช้ Durable Objects
  - server กลาง: ถือ key และข้อมูลของคนอื่น และขัดเงื่อนไข Personal API
- **ผลกระทบ:** ต้องย้าย SDK v1 → v2 และเพิ่ม dependency 3 ตัว เพื่อนต้องสมัคร Cloudflare เอง

## Dependency ใหม่ (ขออนุมัติพร้อมแผนนี้)

| แพ็กเกจ                                     | ทำไม                                                                   | แทนอะไร                              |
| ------------------------------------------ | ---------------------------------------------------------------------- | ------------------------------------ |
| `@modelcontextprotocol/server` 2.5.0       | SDK v2 มี `createMcpHandler` สำหรับ Workers และ stdio สำหรับ `.mcpb` ในตัว | แทน `@modelcontextprotocol/sdk` (v1) |
| `@cloudflare/workers-oauth-provider` 1.4.2 | ทำ OAuth 2.1 server (DCR, CIMD, PKCE, token) แทนการเขียน crypto เอง     | –                                    |
| `wrangler` 4.172.1 (dev)                   | รัน local และ deploy                                                    | –                                    |
| `@cloudflare/vitest-plugin` (dev)          | test Worker ใน workerd (ขออนุมัติเวอร์ชันใน task 004)                       | –                                    |

ตัด `agents` และ `hono` ออกตามผล Spike 002 (เจ้าของอนุมัติ 2026-12-17)

ทุกตัวเลือกเวอร์ชันที่ปล่อยมาแล้วอย่างน้อย 7 วัน และตรวจด้วย OSV ก่อนติดตั้ง

## ความเสี่ยง

| อะไรอาจพัง                                            | ต่อผู้ใช้แล้วเป็นอย่างไร                     | กันไว้อย่างไร                                                                                 |
| ---------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------ |
| SDK v2 เปลี่ยน API จนทำให้ `.mcpb` พัง                   | ผู้ใช้ระดับ 1 ใช้ไม่ได้                      | ย้ายใน task 003 แยกต่างหาก, `npm run verify` ต้องผ่าน, ทดสอบ `.mcpb` ใน Claude Desktop ก่อนไปต่อ |
| CPU เกิน 10 ms บน Free                                | บาง tool error                        | วัดใน Spike 002 และใช้งานจริง 7 วัน ถ้าเกินให้ย่อ JSON ให้น้อยลงหรือแนะนำ Workers Paid ($5)           |
| ChatGPT ไม่ยอมรับ OAuth ของเรา (เช่นเรื่อง `iss`)         | ใช้ได้แค่ Claude                         | ตรวจ metadata ใน Spike 002 และทดสอบ ChatGPT ตั้งแต่ task 007                                  |
| Garmin rate limit จากการแลก key บ่อย (ทุก isolate ใหม่) | tool error ชั่วคราว                     | วัดใน 7 วันแรก ถ้าเกิดให้ cache token ใน KV                                                     |
| เพื่อน deploy ไม่สำเร็จ                                  | ไม่ผ่านตัวชี้วัดข้อ 2                        | คู่มือทีละขั้น และให้เพื่อนคนแรกลองตามแล้วแก้คู่มือ                                                      |
| ปุ่ม Deploy ไม่รองรับการตั้ง secret                        | ขั้นตอนยาวขึ้น                            | ใช้ `wrangler secret put` หรือตั้งผ่าน dashboard แทน                                            |
| Worker ใช้เวลา UTC ทำให้ "วันนี้" ผิดวัน                    | คนไทยที่ถามก่อน 07:00 น. ได้ข้อมูลของเมื่อวาน | ใช้ time zone จากโปรไฟล์ Garmin → var `TIMEZONE` → UTC (AC-19, AC-20)                        |
| clone บน Windows ได้บรรทัดแบบ CRLF ทำให้ Biome ฟ้อง      | เพื่อนที่ใช้ Windows รัน verify ไม่ผ่าน       | `.gitattributes` บังคับ LF (AC-17)                                                           |
| คำสั่งในคู่มือใช้ได้แค่ OS เดียว                              | เพื่อนอีก OS ติดตั้งไม่ได้                    | คู่มือแยกคำสั่ง Windows/macOS และให้เพื่อนแต่ละ OS ทดสอบ (AC-16)                                    |
| ไม่มี Mac ให้ทดสอบ                                      | macOS ไม่ได้รับการพิสูจน์                   | ให้เพื่อนที่ใช้ Mac ทดสอบ ถ้าไม่มีให้จดว่ายังไม่ได้ตรวจ หรือใช้ CI แบบ `macos-latest` ภายหลัง               |

## ทางเลือกอื่นที่พิจารณาแล้วตัดทิ้ง

- **Worker 2 ตัว (auth แยกจาก MCP ผ่าน Service Binding) ตามตัวอย่างใหม่ใน docs:** ทำให้เพื่อนต้อง deploy 2 ตัว ใช้ Worker ตัวเดียวแทน ถ้า Spike พบว่า `OAuthProvider` แบบตัวเดียวใช้ไม่ได้แล้ว ให้กลับมาถามเจ้าของ
- **Bearer token ตายตัวแทน OAuth:** ChatGPT ไม่รับ
- **Cache ข้อมูลสุขภาพใน KV เพื่อลด CPU:** ต้องเก็บข้อมูลสุขภาพ ผิดหลัก "ไม่เก็บ"
