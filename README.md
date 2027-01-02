# ต้นแบบระบบวิจัยสมุนไพรไทยตามมาตรฐาน GACP

**Thai Herbal Research System Prototype (THRSP) under GACP Standards**

ต้นแบบแพลตฟอร์มรับรอง **Good Agricultural and Collection Practices (GACP)** สำหรับสมุนไพรไทย ผู้ยื่นคำขอยื่นคำขอและชำระค่าบริการ เจ้าหน้าที่ตรวจเอกสาร ตรวจประเมินแปลง และออกใบรับรอง การตรวจสอบย้อนกลับเชื่อมกลับถึงแปลงปลูก

| รายการ | รายละเอียด |
|---|---|
| แหล่งทุน | หน่วยบริหารและจัดการทุนด้านการเพิ่มความสามารถในการแข่งขันของประเทศ (บพข. / PMUC) |
| สัญญา | `C05F680149` |
| แผนงาน | `N9 (S1P5)` |
| ระยะเวลาสัญญา | 1 ก.ค. 2568 – 30 มิ.ย. 2569 |
| หน่วยงานวิจัย | มหาวิทยาลัยราชภัฏสวนสุนันทา (SSRU) |
| ผู้ร่วมวิจัย | บริษัท พรีดิกทีฟ เอไอ โซลูชัน จำกัด (Predictive AI Solution Co., Ltd.) |
| สถานะระบบ | ต้นแบบก่อนเปิดให้บริการจริง (pre-production) |

รายละเอียด runtime, invariant และคำสั่งทดสอบอยู่ใน [ARCHITECTURE.md](ARCHITECTURE.md) ประกาศสิทธิและการอนุญาตอยู่ใน [LICENSE](LICENSE)

---

## ต้นแบบตามสัญญา 8 รายการ

ต้นแบบทั้ง 8 รายการด้านล่างตรงกับตารางใน [ARCHITECTURE.md](ARCHITECTURE.md) พร้อมประตู HTTP และบริการที่ระบบใช้จริง

| # | ต้นแบบ | ประตู / ที่ตั้ง | บริการ |
|---|---|---|---|
| 1 | ระบบวิเคราะห์มาตรฐาน GACP | `/api/standards` | `services/standards-analyzer-service.js` |
| 2 | ระบบสำรวจความต้องการและสัมภาษณ์ผู้เชี่ยวชาญ | `/api/surveys` | `services/survey-service.js` |
| 3 | ระบบวิเคราะห์ข้อความและข้อค้นพบจากผู้มีส่วนได้ส่วนเสีย | `/api/surveys/insights` | `services/stakeholder-insight-service.js` |
| 4 | สถาปัตยกรรมแพลตฟอร์ม (RBAC, field encryption, hash-chain) | [ARCHITECTURE.md](ARCHITECTURE.md) | `shared/canonical-rbac.js` |
| 5 | ฐานความรู้สมุนไพร (6 ชนิด × 300 รายการ) | `/api/herbs` | `services/herb-knowledge-service.js` |
| 6 | โมดูลประเมินภาพ / ตรวจความสอดคล้อง (3 โมดูล, 7 โรค, KPI ≥ 85%) | `/api/image-assessment` | โมดูลใน `services/image-assessment/` |
| 7 | การตรวจสอบย้อนกลับและ QR สาธารณะ | `/api/trace` | `services/trace-service.js` |
| 8 | คลังความรู้ SOP และการฝึกอบรม | `/api/training-records` · `/api/sop-documents` | เส้นทางเอกสารภายใต้ `/api` |

ชนิดสมุนไพรในต้นแบบที่ 5 คือ กัญชา ขมิ้นชัน ขิง กระชายดำ ไพล และกระท่อม

### ต้นแบบที่ 1 — ขอบเขตมาตรฐานที่ตัววิเคราะห์ใช้

ตัววิเคราะห์เทียบคำขอทีละหัวข้อกับมาตรฐานที่ลงทะเบียนในระบบ ได้แก่

- มาตรฐานไทยที่กรมการแพทย์แผนไทยและการแพทย์ทางเลือก (DTAM) ยอมรับ ซึ่งอ้าง มกษ. 3502-2561 และประกาศกรมฯ พ.ศ. 2568
- WHO GACP (WHO guidelines on GACP for medicinal plants, 2003)
- ASEAN GAP (ASEAN GAP for fresh fruit and vegetables, 2006) พร้อมตารางอ้างอิง 10 ประเทศอาเซียน

ขอบเขตนี้ตรงกับสถาปัตยกรรมปัจจุบันใน [ARCHITECTURE.md](ARCHITECTURE.md) ซึ่งระบุตัววิเคราะห์เป็นชุดมาตรฐานไทย / WHO / ASEAN

### ต้นแบบที่ 6 — โมดูลประเมินภาพและตรวจความสอดคล้อง

ต้นแบบที่ 6 เป็นโมดูลประเมินภาพและตรวจความสอดคล้อง ประกอบด้วย 3 โมดูล

| โมดูล | หน้าที่ |
|---|---|
| 6.1 | ตรวจคุณภาพและความสมบูรณ์ของภาพ รวมถึงความสมบูรณ์ของพืชและระยะเก็บเกี่ยว |
| 6.2 | ให้คะแนนคุณภาพผลผลิต |
| 6.3 | จำแนกโรคพืช 7 โรค ได้แก่ ใบไหม้ ราแป้ง ใบจุด โคนเน่า ยอดเหี่ยว แมลงศัตรูพืช และไวรัส |

เกณฑ์ตามสัญญาคือความแม่นยำไม่ต่ำกว่า 85% ต่อโมดูล ผลจากโมดูลนี้เป็นคำแนะนำต่อผู้ตรวจประเมิน และไม่ใช่คำตัดสินการรับรอง GACP

---

## คลังข้อมูลวิจัยตามภาคผนวก 4

การส่งออกชุดข้อมูลวิจัยเป็นพื้นผิวสัญญาแยกจากต้นแบบทั้ง 8 รายการ อยู่ที่ `/api/datasets` แหล่งจริงของโดเมนและรายการลบ/ถอนคือ [apps/backend/data/datasets/dataset-domains.js](apps/backend/data/datasets/dataset-domains.js)

โดเมนที่เผยแพร่ (`DATASET_DOMAINS`) มี 5 ชุด

| คีย์ | ความหมาย |
|---|---|
| `cultivation-logs` | บันทึกกิจกรรมการเพาะปลูก |
| `harvest-batches` | รุ่นเก็บเกี่ยว |
| `trace-scans` | เหตุการณ์สแกน QR ตรวจสอบย้อนกลับ |
| `survey-responses` | คำตอบแบบสำรวจความต้องการ |
| `survey-questions` | คำถามของแบบสำรวจ |

รายการลบ / ถอน (`DATASET_LISTS`) มี 3 ชุด

| คีย์ | ความหมาย |
|---|---|
| `cultivation-logs/deleted` | รายการบันทึกกิจกรรมที่ถูกลบ |
| `harvest-batches/deleted` | รายการรุ่นเก็บเกี่ยวที่ถูกลบ |
| `survey-responses/withdrawn` | รายการคำตอบที่ถอนความยินยอมแล้ว |

การส่งออกเผยแพร่เฉพาะคีย์เหล่านี้ คำตอบแบบสำรวจออกจากระบบได้เมื่อผู้ตอบให้ความยินยอมตามรุ่นประกาศวิจัยที่ระบบยอมรับ และยังไม่ถอนความยินยอม

---

## ธรรมาภิบาลและความคุ้มครองข้อมูล

### การแยกหน้าที่ตาม ISO/IEC 17065 ข้อ 7.6

การประเมินผลกับการตัดสินใจรับรองเป็นคนละการกระทำ และต้องทำโดยคนละคน

- `FIELD_INSPECTOR` บันทึกผลตรวจ ณ แปลง (`auditorId`)
- `CERTIFICATE_APPROVER` ตัดสินการรับรอง (`headAuditorId`)
- บุคคลเดียวกันต้องไม่ถือทั้งสองบทบาทในคำขอเดียวกัน
- `certificationDecisionRefusal()` และ `buildTransitionUpdate()` ปฏิเสธสถานะ `APPROVED` เมื่อ `auditorId === actorId`
- ชุดทดสอบที่ตรึงกติกานี้คือ [apps/backend/__tests__/unit/phase0-iso-17065-separation.test.js](apps/backend/__tests__/unit/phase0-iso-17065-separation.test.js)

### PDPA — บัญชีความยินยอมและบันทึกตรวจสอบ

`UserConsentEvent` (`user_consent_events`) เป็นบัญชีแบบเพิ่มได้อย่างเดียว (append-only) การให้หรือถอนความยินยอมบันทึกเป็นแถวใหม่ แถวเดิมไม่ถูกแก้หรือลบ migration `20261105120000_user_consent_events` ติดตั้งทริกเกอร์ `user_consent_events_append_only` และ `user_consent_events_no_truncate`

`AuditLog` เป็นบันทึกตรวจสอบแบบ hash-chain ต่อองค์กร แต่ละแถวมี `previousHash` และ `currentHash` และทริกเกอร์ปฏิเสธการแก้หรือลบภายหลัง

### การเข้ารหัสฟิลด์และการค้นหาด้วย HMAC

ข้อมูลส่วนบุคคลที่กำหนดถูกเข้ารหัสระดับฟิลด์เมื่อเปิด `ENABLE_PDPA_FIELD_ENCRYPTION` การค้นหาตัวระบุใช้ค่า HMAC (`hashForLookup` / `AUTH_LOOKUP_HMAC_KEY`) เพื่อไม่ต้องเก็บค่าต้นทางไว้ในดัชนีค้นหา

---

## ค่าบริการรับรองที่ระบบตั้งค่าไว้

ค่าบริการคิดต่อ 1 รูปแบบการปลูก และรวมภาษีมูลค่าเพิ่ม 7% แล้ว อัตราที่ระบบตั้งค่าไว้มีดังนี้ และยังรอการยืนยันอย่างเป็นทางการ

| งวด | ค่าบริการ | VAT 7% | ยอดชำระ |
|---|---|---|---|
| ระยะที่ 1 ตรวจเอกสาร | 5,500 บาท | 385 บาท | **5,885 บาท** |
| ระยะที่ 2 ตรวจประเมินและรับรอง | 27,500 บาท | 1,925 บาท | **29,425 บาท** |
| รวม | 33,000 บาท | 2,310 บาท | **35,310 บาท** |

แหล่งค่าบริการในโค้ดคือ `apps/backend/config/business-rules.js` ข้อความเงื่อนไขที่ผู้ยื่นคำขอยอมรับอยู่ใน [docs/legal/payment-terms-th-v1.3.md](docs/legal/payment-terms-th-v1.3.md)

---

## สถาปัตยกรรมและเทคโนโลยี

ระบบรันสองแอปหลัก คือ `apps/backend` และ `apps/web-app` มี Nginx เป็นประตูหน้า และจัดชุดด้วย Docker Compose ตัวจัดการแพ็กเกจคือ pnpm

| ชั้น | เทคโนโลยี |
|---|---|
| Backend | Node.js 24, Express, Prisma, PostgreSQL, Redis |
| Web | Next.js App Router, Tailwind CSS |
| ประตูหน้า | Nginx |
| การจัดชุด | Docker Compose (`docker-compose.yml` สำหรับเครื่องพัฒนา, `docker-compose.prod.yml` สำหรับ production) |
| แพ็กเกจ | pnpm workspace |

สคีมา Prisma อยู่ที่ [apps/backend/prisma/schema](apps/backend/prisma/schema) แบบหลายไฟล์ (`prismaSchemaFolder`) ไฟล์ `schema.prisma` ไฟล์เดียวไม่มีในสาขานี้ จากการนับบรรทัด `model` ในโฟลเดอร์ดังกล่าว ได้ **89 โมเดล** จากไฟล์ `.prisma` 34 ไฟล์

คำอธิบายมาตรฐาน มกษ. 3502-2561 ด้านการบันทึกและการตรวจสอบย้อนกลับอยู่ใน [docs/standards/tas-3502-2561-records-and-traceability.md](docs/standards/tas-3502-2561-records-and-traceability.md)

---

## การเริ่มใช้งานและการทดสอบ

คัดลอกจาก [ARCHITECTURE.md](ARCHITECTURE.md) ต้องมีไฟล์ `.env` ที่ตั้ง `DB_PASSWORD` ก่อนยกชุด Docker และต้องมี `.env.production` ก่อนยกชุด production ค่าตัวอย่างของแต่ละแอปอยู่ที่ [apps/backend/.env.example](apps/backend/.env.example) และ [apps/web-app/.env.example](apps/web-app/.env.example)

```bash
pnpm install --frozen-lockfile

# Backend unit tests
cd apps/backend && NODE_ENV=test npx jest --config jest.config.cjs --testPathPatterns '__tests__/unit' --forceExit

# Phase 0 safety net (6 suites)
cd apps/backend && NODE_ENV=test npx jest --config jest.config.cjs \
  --testPathPatterns '__tests__/unit/(server-timing-and-route-telemetry|phase0-iso-17065-separation|phase0-golden-contract-smoke|admin-routes-rbac|admin-requirement-rules-routes|admin-certificates-revise-route)' \
  --no-coverage --forceExit

# Web typecheck
cd apps/web-app && npx tsc -p tsconfig.json --noEmit

# Web E2E (canonical suite)
cd apps/web-app && npx playwright test --config=playwright.config.ts

# Local stack / production stack
docker compose -f docker-compose.yml up -d
docker compose -f docker-compose.yml --profile test up -d
docker compose --env-file .env.production -f docker-compose.prod.yml up -d
```

ชุดเครื่องพัฒนาใช้ [docker-compose.yml](docker-compose.yml) ชุด E2E และ k6 แบบแยกใช้ `--profile test` ชุด production ใช้ [docker-compose.prod.yml](docker-compose.prod.yml) บนเครื่องพัฒนา Nginx เปิดที่พอร์ต `8080` (HTTP) และ `8443` (HTTPS)

คู่มือสคริปต์ปฏิบัติการอยู่ใน [scripts/readme.md](scripts/readme.md)

---

## เอกสารที่เกี่ยวข้อง

- [ARCHITECTURE.md](ARCHITECTURE.md) — แผนที่ระบบ runtime, ต้นแบบตามสัญญา และคำสั่งสร้าง/ทดสอบ
- [LICENSE](LICENSE) — ประกาศสิทธิใน repository นี้
- [scripts/release/delivery/README.notice.md](scripts/release/delivery/README.notice.md) — ประกาศลิขสิทธิ์ของชุดส่งมอบ
- [apps/backend/data/datasets/dataset-domains.js](apps/backend/data/datasets/dataset-domains.js) — ทะเบียนโดเมนคลังข้อมูลตามภาคผนวก 4

---

## กิตติกรรมประกาศ

โครงการต้นแบบระบบวิจัยสมุนไพรไทยตามมาตรฐาน GACP ได้รับทุนสนับสนุนจากหน่วยบริหารและจัดการทุนด้านการเพิ่มความสามารถในการแข่งขันของประเทศ (บพข. / PMUC) ตามสัญญาเลขที่ `C05F680149` แผนงาน `N9 (S1P5)` ระยะเวลาสัญญา 1 ก.ค. 2568 – 30 มิ.ย. 2569

งานวิจัยดำเนินการโดยมหาวิทยาลัยราชภัฏสวนสุนันทา ร่วมกับบริษัท พรีดิกทีฟ เอไอ โซลูชัน จำกัด

---

## สิทธิและการอนุญาต

สิทธิในซอร์สโค้ด เอกสาร และการออกแบบเป็นไปตาม [LICENSE](LICENSE) การส่งมอบ การเปิดใช้งาน หรือการเข้าถึง repository ไม่ถือเป็นการโอนสิทธิหรืออนุญาตโดยปริยาย
