# Architecture Decision Records

## ADR-002: Self-host บน Cloudflare — Worker ตัวเดียวใน repo เดิม, login ด้วยรหัสผ่านเจ้าของ

- **สถานะ:** Proposed (รออนุมัติพร้อม `docs/specs/001-cloudflare-self-host/plan.md`)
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

**ผล Spike:** (กรอกหลังทำ task 002)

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
