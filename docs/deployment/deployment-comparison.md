# Perbandingan deployment: pilihan hosting dan keputusan

> **Status:** keputusan rekomendasi dibuat 2026-12-12, menunggu persetujuan owner. Analisis di bawahnya dibuat 2026-11-21 sampai 2026-11-23 untuk demo interview. Evaluasi Alibaba ditambahkan 2026-12-12.
> **Isi:** stack dan harga tujuh bundle (bagian 0), keputusan dan biayanya (bagian 1), ringkasan stack per lapisan (bagian 2), analisis per komponen dan bundle (bagian 3 sampai 6), evaluasi Alibaba (bagian 7), dan gap analysis AI engineering (lampiran).
> **Dokumen terkait:** langkah eksekusi di [deployment-runbook.md](deployment-runbook.md), evaluasi host lokal MicroPod di [deployment-micropod-evaluation.md](deployment-micropod-evaluation.md), dan status eksekusi di [PF-156](../../plans/in-progress/PF-156-deploy-bundle-a-auto-deploy-todo.md).
> **Menggantikan:** plan lama PF-122 (Cloudflare + Koyeb + Render, sudah dihapus). Battle plan lama di `docs/records/battle-plans/PF-105-deployment-strategy-*.md` ditulis sebelum auth (PF-S08/S09) dan internal auth AI service (PF-S15), jadi anggap sudah usang.
> **Catatan angka:** limit free tier dicek lewat web search pada 2026-11-21 sampai 2026-11-23, Alibaba pada 2026-12-12, dan harga bundle di bagian 0 dicek ulang dari halaman pricing atau API harga resmi pada 2026-12-13. Free tier sering berubah, jadi cek lagi di halaman pricing resmi sebelum eksekusi. Angka yang sumbernya lemah atau belum diverifikasi ditandai ⚠.

## 0. Isi tiap bundle

Bundle adalah satu paket stack lengkap dari database sampai frontend. Ada tujuh, dan yang dipilih adalah **Bundle A** (alasannya di bagian 1). "Satu VPS" (Bundle G) tidak terikat merek dan bukan MicroPod. MicroPod dievaluasi terpisah di [deployment-micropod-evaluation.md](deployment-micropod-evaluation.md).

| Bundle | API .NET dan AI service | Region | Cara deploy | Kartu kredit | Cold start | Kapan dipilih |
|---|---|---|---|---|---|---|
| **A. GCP** 🏆 | Cloud Run | Jakarta atau Singapore | `deploy.yml` sudah ditulis | Wajib | Beberapa detik | Sekarang |
| **B. Azure** | Container Apps | Singapore | Workflow belum ada | Wajib | Beberapa sampai belasan detik ⚠ | Label "Azure" lebih bernilai |
| **C. AWS** | Lightsail container service (alternatif: ECS Express Mode di Fargate) | Singapore atau Jakarta | Workflow belum ada | Wajib | Tidak ada | Melamar ke perusahaan yang memakai AWS |
| **D. Alibaba** | Serverless App Engine (alternatif: Simple Application Server, VPS) | Singapore atau Jakarta | Workflow belum ada | Wajib | Belum diukur | Melamar ke perusahaan yang memakai Alibaba |
| **E. Tencent** | Lighthouse (VPS), docker compose | Singapore atau Jakarta | SSH dan `docker compose up` | Belum diverifikasi | Tidak ada | Mau VPS semurah mungkin |
| **F. Tanpa kartu** | Render Free, dua web service | Singapore | Render build dari Dockerfile di repo | Tidak | Sekitar 1 menit | Sama sekali tidak mau memasukkan kartu |
| **G. Satu VPS** | VPS merek apa pun, docker compose | Singapore | SSH dan `docker compose up` | Tergantung vendor | Tidak ada | Tidak mau cold start, dan sanggup mengurus server |

Bundle E pada dasarnya adalah Bundle G dengan vendor Tencent. Saya tidak menemukan harga layanan container serverless Tencent yang bisa diverifikasi, jadi itu belum dinilai.

### Biaya per bulan

Dicek 2026-12-13, belum termasuk pajak, domain, database, dan token LLM. Asumsi: API 1 vCPU / 1 GB dan AI service 1 vCPU / 2 GB, kecuali disebut. "Demo" berarti jarang dipakai. "Selalu nyala" berarti 24 jam sebulan penuh. RAM AI service baru diukur saat idle (404 MiB, lihat bagian 5.3). Puncaknya saat chat belum, jadi ukuran ini masih perkiraan.

| Bundle | Demo | Selalu nyala | Catatan |
|---|---|---|---|
| **A. GCP** | $0 | Sekitar $40 sampai $45 (`min-instances=1` di keduanya, tarif idle) | Jatah gratis di Singapore dan Jakarta (Tier 2) hanya sekitar 128 ribu vCPU-detik dan 257 ribu GiB-detik per bulan. |
| **B. Azure** | $0 | Sekitar $45 (API 0,5 vCPU / 1 GiB) | Jatah gratis 180 ribu vCPU-detik dan 360 ribu GiB-detik. Azure Container Registry Basic sekitar $5/bulan; pakai GitHub Container Registry kalau mau tetap $0. |
| **C. AWS** | $55 | $55 (Small $15 untuk API, Medium $40 untuk AI) | ECS Express Mode (Fargate, API 0,5 vCPU) sekitar $90 ke atas karena ada load balancer dan IPv4 publik. Satu VPS Lightsail 4 GB $24. Kredit akun baru sampai $200 selama 6 bulan. |
| **D. Alibaba** | Bayar per pemakaian, tanpa jatah gratis bulanan | Sekitar $76 ⚠ | VPS Simple Application Server: 2 GB $9, 4 GB $19. |
| **E. Tencent** | Sama dengan selalu nyala | $6 sampai $10 (VPS 2 vCPU / 4 GB) | Trial 3 bulan untuk akun baru (2 vCPU / 2 GB). |
| **F. Tanpa kartu** | $0 | Tidak bisa | 512 MB per service, jadi AI service kemungkinan kehabisan memori ⚠. 750 jam per bulan dibagi kedua service. |
| **G. Satu VPS** | Sama dengan selalu nyala | $6 sampai $24 (4 GB) | Contoh 4 GB: Tencent $6, Alibaba $19, DigitalOcean $24, AWS Lightsail $24, Hetzner Singapore €26,99, Biznet Gio Rp209.000. |

Dasar hitungan: tarif idle Cloud Run Singapore $0,0000035 per vCPU-detik dan per GiB-detik; tarif idle Container Apps Southeast Asia $0,000004; Fargate x86 Singapore dan Jakarta $0,05056 per vCPU-jam dan $0,00553 per GB-jam, load balancer $0,0252 per jam, IPv4 publik $0,005 per jam; SAE $0,00001069 per CU (tabel region di halaman Alibaba ambigu ⚠). Waktu CPU aktif tidak dihitung.

### Yang sama di semua bundle

| Lapisan | Pilihan |
|---|---|
| Database, Auth, Storage, Realtime | Supabase Cloud, region Singapore |
| Frontend | Cloudflare Pages (bagian 1.1). Di Bundle B boleh diganti Azure Static Web Apps kalau ingin semuanya Azure. |
| LLM | Gemini API |
| LLM tracing | Langfuse Cloud Hobby |
| Observability | Log bawaan host dulu, Grafana Cloud Free menyusul |
| CI | GitHub Actions `ci.yml` |

Skor dan kriteria perbandingan ada di bagian 6, dan alternatif per lapisan di bagian 2.

---

## 1. Keputusan: supaya app live dulu

**Pertanyaan:** untuk startup, pakai apa supaya app cepat live? Kecepatan dan scaling diurus belakangan.

**Pakai Bundle A: Supabase Cloud (Singapore), Google Cloud Run untuk API dan AI service, dan Cloudflare Pages untuk frontend.**

Alasan utamanya bukan harga atau performa, tapi jarak ke live. Bundle A adalah satu-satunya opsi yang pekerjaannya sudah hampir selesai:

- Perubahan kode supaya API dan AI service aman di-deploy sudah di-merge lewat PR #130 (PF-156 Phase 1).
- Runbook langkah demi langkah sudah ada: [deployment-runbook.md](deployment-runbook.md).
- Workflow deploy otomatis ([deploy.yml](../../.github/workflows/deploy.yml)) sudah ditulis dan tinggal dinyalakan.

Opsi lain semuanya mulai dari nol: akun baru, cara deploy baru, dan runbook baru.

### 1.1 Satu perubahan dari rencana demo: frontend di Cloudflare Pages

Rencana demo memakai Vercel Hobby. Untuk startup, ganti ke **Cloudflare Pages** dari awal. Vercel Hobby hanya boleh untuk penggunaan pribadi non-komersial, dan startup itu komersial. Cloudflare Pages gratis tanpa klausul itu, sama mudahnya untuk SPA Vite, dan memilihnya sekarang menghindari migrasi nanti.

Dampaknya ke PF-156 kecil: STEP 13 (env frontend, CORS, dan Auth URL) dan STEP 16 (deploy frontend dari workflow) menunjuk ke Cloudflare, bukan Vercel. Sampai keputusan ini disetujui, runbook dan PF-156 masih menulis Vercel.

### 1.2 Kenapa bukan yang lain

| Opsi | Alasan tidak dipilih sekarang |
|---|---|
| Azure Container Apps (Bundle B) | Jatah gratisnya sama dengan Cloud Run, tapi belum ada runbook dan workflow-nya. Cold start kemungkinan lebih lambat ⚠ (belum diukur). Layak dipilih kalau label "Azure" lebih bernilai, misalnya untuk interview di perusahaan .NET atau Microsoft. |
| AWS (Bundle C) | Tidak ada padanan Cloud Run yang gratis untuk dua container: paling murah sekitar $55/bulan di Lightsail container service. App Runner sudah tertutup untuk pelanggan baru, dan akun free plan ditutup setelah masa kredit habis. Baru layak kalau interview yang dituju memakai AWS. Lambda belum diteliti. |
| Alibaba Cloud (Bundle D) | Tidak ada jatah container gratis bulanan, hanya trial untuk akun baru. Masih berguna sebagai VPS atau Qwen sebagai provider LLM tambahan (bagian 7). |
| Tencent Cloud (Bundle E) | VPS-nya paling murah, tapi tetap VPS yang harus diurus sendiri. Layanan container serverless-nya belum diverifikasi. |
| MicroPod | Vendor belum terverifikasi: syarat layanan dan badan hukum tidak ditemukan. Startup finance tidak boleh menitipkan secret database dan data keuangan user ke vendor seperti itu sebelum PF-159 lolos. Detail di [deployment-micropod-evaluation.md](deployment-micropod-evaluation.md). |
| VPS sendiri (Bundle G) | Tidak ada cold start, tapi kita harus mengurus TLS, update OS, restart, dan backup sendiri. Itu waktu yang lebih baik dipakai untuk produk. |

### 1.3 Biaya: sekarang dan saat ada user sungguhan

| Komponen | Saat baru live (owner dan beberapa tester) | Saat user asing mulai masuk |
|---|---|---|
| Supabase | Free, $0 | **Pro, $25/bulan.** Project Free pause setelah 7 hari tidak aktif, dan backup harian kemungkinan hanya ada di Pro ⚠ (cek di halaman pricing). Data keuangan user tidak boleh tanpa backup. |
| Cloud Run (API dan AI service) | $0 dalam jatah bulanan | Tetap $0 sampai trafik melewati jatah. Pasang budget alert dari hari pertama. |
| LLM | Gemini free tier, khusus data sintetis atau data owner | **Gemini berbayar.** Data di free tier boleh dipakai Google untuk training, jadi data user sungguhan tidak boleh lewat free tier (PF-149). Biayanya per token. |
| Frontend | Cloudflare Pages, $0 | Tetap $0 |
| Observability | Log bawaan Cloud Run saja | Grafana Cloud Free dan Langfuse Hobby bisa menyusul |

Jadi biaya awalnya $0. Biaya pertama yang nyata adalah sekitar $25/bulan untuk Supabase Pro, ditambah token Gemini, begitu orang lain mulai memasukkan data keuangan mereka.

### 1.4 Langkah menuju live

1. ✅ Merge PR #130 (PF-156 Phase 1).
2. Jalankan PF-156 Phase 2 (STEP 10 sampai STEP 14), dengan frontend diganti ke Cloudflare Pages. Langkah akun, kartu, dan dashboard dikerjakan owner. Perintah `gcloud` dan `supabase` bisa dijalankan agent setelah owner login.
3. Nyalakan deploy otomatis (PF-156 Phase 3) setelah deploy manual pertama berhasil.

PF-159 (MicroPod) tidak perlu ditunggu. Trial-nya tetap bisa dijalankan nanti sebagai cara menghilangkan cold start.

### 1.5 Scaling belakangan: kapan pindah atau menambah

| Gejala | Langkah | Kira-kira biayanya |
|---|---|---|
| Cold start terasa mengganggu user | Set `min-instances=1` di Cloud Run, atau jalankan trial MicroPod (PF-159) | Sekitar $18/bulan untuk API (1 vCPU / 1 GiB) dan $27 untuk AI service (1 vCPU / 2 GiB) di Singapore, sebelum potongan free tier |
| Database mendekati 500 MB, atau ada user aktif | Upgrade Supabase ke Pro | $25/bulan |
| Kuota Gemini habis, atau jawaban lambat | Gemini berbayar, lalu caching (PF-AI012) | Per token |
| Trafik melewati jatah gratis Cloud Run | Naikkan `max-instances` sambil memantau budget alert | Per pemakaian |

### 1.6 Bukan soal hosting, tapi wajib sebelum user asing masuk

Bagian-bagian ini tidak menghalangi app live untuk owner, tapi menghalangi app dibuka untuk orang lain:

- **Signup masih dimatikan.** App sekarang hanya untuk satu akun owner. Membuka signup perlu batas biaya LLM per user. Rate limit per user untuk route AI sudah ada (PF-157).
- **Compliance.** App ini menyimpan data keuangan pribadi dan memberi skor serta saran. Sebelum user asing masuk, jalankan `/compliance` untuk perlindungan data pribadi dan batas saran keuangan berizin (OJK).
- **Data sungguhan butuh LLM berbayar dan backup database**, seperti di tabel biaya.

---

## 2. Ringkasan stack per lapisan

Satu tabel dari lapisan paling belakang (data) sampai paling depan (frontend), dengan satu pilihan utama dan dua alternatif per lapisan. Alternatif menyebut penyedianya (AWS, GCP, Azure, atau pihak ketiga) di dalam sel. Kolom batas gratis menjelaskan pilihan utama, kecuali alternatifnya disebut.

| Lapisan (belakang → depan) | Komponen di app ini | Pilihan Utama | Alternative 1 | Alternative 2 | Batas gratis dan sampai kapan |
|---|---|---|---|---|---|
| Database, Auth, Storage, Realtime | Postgres 17 + pgvector, GoTrue, Storage `bank-statements`, Realtime, PostgREST | **Supabase Cloud Free, region Singapore (recommended)** | Azure Database for PostgreSQL (free 12 bulan untuk akun baru ⚠). Tidak membawa Auth, Storage, dan Realtime. | AWS RDS + Cognito + S3, dirakit sendiri. Kode `supabase-csharp` tidak bisa dipakai apa adanya. (GCP Cloud SQL juga tidak punya free tier berguna.) | DB 500 MB, Storage 1 GB, egress 5 GB, 50k MAU. **Tanpa batas waktu**, tapi project **pause setelah 7 hari tidak aktif** dan harus di-resume manual. Pro $25/bulan begitu ada user sungguhan (bagian 1.3). |
| Secret dan konfigurasi | API key LLM, `INTERNAL_API_KEY`, `OWNER_SIGNING_SECRET`, connection string | **GCP: env var Cloud Run, atau Secret Manager (recommended)** | Azure: Container Apps secrets (Key Vault berbayar kecil ⚠) | AWS: Secrets Manager (berbayar setelah trial ⚠) | Env var dan secret bawaan Cloud Run tidak menambah biaya. Secret Manager punya jatah gratis kecil ⚠. |
| LLM provider | Gemini (utama), Anthropic (alternatif), embedding OpenAI (opsional) | **Gemini API free tier langsung (recommended untuk data sintetis)** | GCP Vertex AI (bayar per token, bisa dari kredit trial) | Azure OpenAI atau AWS Bedrock (bayar per token) | Gratis dengan rate limit, **tanpa batas waktu** selama kebijakan Google tidak berubah ⚠. Data free tier boleh dipakai untuk training, jadi pakai **data sintetis** saja (PF-149). Data user sungguhan butuh Gemini berbayar. |
| Container registry | Image API dan image AI service | **GCP Artifact Registry, atau `gcloud run deploy --source` (recommended)** | Azure Container Registry | AWS ECR | ACR: satu registry Standard gratis **12 bulan**. Artifact Registry dan ECR punya jatah kecil ⚠. |
| AI service (container berat) | FastAPI Python 3.12: langgraph, langchain, litellm, PyMuPDF, flashrank. Chat SSE. RAM kemungkinan di atas 512 MB. | **GCP Cloud Run, RAM 1 sampai 2 GiB (recommended)** | Azure Container Apps Consumption, sampai 4 GiB per replica | AWS Fargate/ECS Express Mode (tidak ada jatah gratis ⚠). Lambda belum dicek apakah muat untuk dependency berat dan SSE. App Runner **ditutup untuk pelanggan baru sejak 30 Apr 2026**. | Container Apps: 180k vCPU-detik, 360k GiB-detik, 2 juta request per bulan. Cloud Run di Jakarta dan Singapore (Tier 2): sekitar 128k vCPU-detik dan 257k GiB-detik. **Tanpa batas waktu**, reset tiap bulan. Butuh kartu kredit. |
| API .NET 10 (container) | Dockerfile `apps/api`, port 7208, banyak call PostgREST per request | **GCP Cloud Run, 1 vCPU, Jakarta atau Singapore (recommended)** | Azure Container Apps Consumption, Southeast Asia (Singapore) | AWS Fargate/ECS Express Mode (tanpa jatah gratis ⚠, App Runner ditutup) | Jatah sama dengan baris AI service dan **dibagi dengannya** dalam satu billing account (GCP) atau subscription (Azure). Set `max-instances=1` (GCP) atau max replicas 1 (Azure) dan pasang budget alert. |
| Observability (metrics, logs, traces) | OTel → Alloy → Prometheus, Loki, Tempo → Grafana (lokal) | **Grafana Cloud Free (recommended)** | GCP Cloud Logging dan Cloud Trace (jatah gratis ⚠) | Azure Monitor / Application Insights, atau AWS CloudWatch / X-Ray (jatah gratis ⚠) | Metrics 10k series, logs 50 GB/bulan, traces 50 GB/bulan, retensi 14 hari. **Tanpa batas waktu**. Perlu ubah exporter OTel ke HTTP/protobuf lewat TLS (runbook Langkah 16). |
| LLM tracing | Langfuse (sudah dipakai) | **Langfuse Cloud Hobby (recommended)** | Tidak ada padanan bawaan di AWS, GCP, atau Azure. Matikan tracing LLM dan cukup pakai log platform. | (tidak ada) | Sekitar 50k unit/bulan ⚠, retensi 30 hari. **Tanpa batas waktu**. |
| CI/CD | GitHub Actions `ci.yml` dan `deploy.yml` | **GitHub Actions (recommended)**: deploy manual pertama, lalu `deploy.yml` lewat Workload Identity Federation | GCP Cloud Build | Azure DevOps Pipelines, atau AWS CodeBuild | `ci.yml` sudah berjalan. `deploy.yml` sudah ditulis dan tidak jalan sampai variable repo `DEPLOY_ENABLED` bernilai `true` (runbook Langkah 15). |
| Frontend (SPA statis) | React 18 + Vite, perlu SPA fallback | **Cloudflare Pages (recommended untuk startup)** | Vercel Hobby, hanya untuk **non-commercial personal use**. Masih dipakai runbook dan PF-156 sampai keputusan bagian 1 disetujui. | Azure Static Web Apps Free. (AWS Amplify Hosting atau S3 + CloudFront, dan Firebase Hosting di GCP, juga bisa.) | Cloudflare: bandwidth dan request statis unlimited, 500 build/bulan, tanpa klausul non-commercial. Vercel Hobby gratis **tanpa batas waktu**, tapi startup wajib Pro ($20/bulan). |
| Domain | `*.pages.dev` atau `*.vercel.app`, dan `*.run.app` | **Domain bawaan platform (recommended)** | Custom domain dari registrar, sekitar $10/tahun | Cloud DNS (GCP), Route 53 (AWS), atau Azure DNS (berbayar) | Domain bawaan gratis. Custom domain opsional, tapi terlihat lebih rapi. |

Kredit sign-up per cloud dan masa berlakunya ada di bagian 6. Kredit itu bukan dasar rencana ini, karena yang dipakai adalah jatah bulanan tanpa batas waktu.

---

## 3. Inventaris komponen

Stack yang sekarang berjalan secara lokal, dan apa yang perlu di-host di cloud:

| Komponen | Isi | Perlu di-host? | Kebutuhan khusus |
|---|---|---|---|
| **Frontend** | React 18 + Vite SPA, build jadi file statis | Ya | Env saat build: `VITE_API_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_AI_CHAT_ENABLED`. Perlu SPA fallback (semua route diarahkan ke `index.html`). |
| **API** | .NET 10, Docker image (`apps/api/Dockerfile`, port 7208) | Ya | Runtime .NET (container). Banyak call PostgREST per request, jadi **harus satu region dengan database**. Startup .NET butuh CPU yang layak. |
| **AI service** | FastAPI Python 3.12 (`services/ai-service/Dockerfile`, port 8000) | Ya | Dependency berat: langgraph, langchain, litellm, smolagents, PyMuPDF, flashrank (model reranker ONNX), asyncpg. RAM idle 404 MiB (diukur lokal, bagian 5.3), jadi puncaknya kemungkinan besar di atas 512 MB. Ada streaming SSE untuk chat. Konek langsung ke Postgres (pgvector). |
| **Database + BaaS** | Supabase: Postgres 17 + pgvector, Auth (GoTrue), Storage (`bank-statements`), Realtime, PostgREST | Ya | App bergantung ke semua fitur Supabase, bukan hanya Postgres. |
| **Observability** | OTel → Alloy → Prometheus + Loki + Tempo → Grafana (Docker lokal) | Opsional | Di cloud, stack lokal ini tidak perlu di-host. Ganti dengan layanan OTLP managed. |
| **LLM observability** | Langfuse | Opsional | Sudah pakai Langfuse Cloud (`langfuse_host` default `cloud.langfuse.com`). |
| **LLM provider** | Gemini (utama), Anthropic (alternatif), OpenAI (embedding opsional), TypeSafe Jev (opsional) | Tidak (API eksternal) | Butuh API key dan batas biaya. |
| **CI** | GitHub Actions `ci.yml` | Sudah ada | Job deploy ada di `deploy.yml`. |

Komponen yang **tidak** perlu di-host: Alloy, Prometheus, Loki, Tempo, Grafana lokal, Supabase Studio, dan Inbucket. Semuanya hanya untuk dev lokal.

Sebagai gambaran, Supabase lokal saja memakai sekitar 1 GB RAM di 10 container (diukur dengan `docker stats`). Karena itu, self-host Supabase di VM gratis yang kecil tidak realistis.

---

## 4. Kenapa tidak semuanya di Vercel?

Banyak orang pakai Vercel karena project mereka Next.js atau full-stack JavaScript. Di situ frontend dan backend sama-sama berjalan sebagai Vercel Functions. Project ini berbeda karena punya tiga runtime:

| Komponen | Bisa di Vercel? | Alasan |
|---|---|---|
| Frontend (Vite SPA) | ✅ Ya, sangat cocok | Static hosting, preview deploy per PR, domain `*.vercel.app` gratis. |
| API .NET 10 | ❌ Tidak | Vercel tidak punya runtime .NET dan tidak menjalankan container Docker. |
| AI service Python | ❌ Praktisnya tidak | Vercel punya runtime Python, tapi bundle function-nya dibatasi ukuran (⚠ sekitar 250 MB unzipped, cek lagi). Dependency LangChain, LangGraph, litellm, smolagents, dan PyMuPDF hampir pasti melewati batas itu. Hobby juga dibatasi 300 detik per eksekusi dan sekitar 4 jam active CPU per bulan ⚠. Agent dan chat SSE tidak cocok dengan model ini. |
| Database | ❌ | Vercel Postgres/Marketplace bukan Supabase. App ini butuh Auth, Storage, dan Realtime dari Supabase. |

Soal lisensi: Hobby hanya untuk **non-commercial personal use**. Demo portfolio untuk interview masuk kategori itu, tapi startup tidak. Untuk penggunaan komersial, Vercel mewajibkan Pro ($20/bulan). Itu alasan keputusan di bagian 1 memakai Cloudflare Pages.

**Kesimpulan:** Vercel hanya cocok untuk frontend, dan polanya umum: frontend di host statis, backend di tempat lain.

---

## 5. Perbandingan per komponen

### 5.1 Frontend (SPA statis)

| | **Cloudflare Pages / Workers Static Assets** | **Vercel Hobby** | **Netlify Free** | **Azure Static Web Apps Free** |
|---|---|---|---|---|
| Biaya | $0 | $0 | $0 | $0 |
| Limit utama | Bandwidth dan request statis unlimited, 500 build/bulan | Non-commercial saja. Akun bisa di-pause kalau melewati limit, tanpa tagihan. | Kredit bulanan (model kredit sejak 2025) ⚠ | 100 GB bandwidth ⚠ |
| SPA fallback | Pages otomatis. Workers perlu `not_found_handling: single-page-application`. | Perlu `vercel.json` rewrites | `_redirects` | `staticwebapp.config.json` |
| Preview deploy per PR | ✅ | ✅ Sangat bagus | ✅ | ✅ |
| Nilai untuk interview | Dikenal | Nama paling dikenal | Dikenal | Bagus kalau ceritanya "Azure" |
| **Peran** | **🏆 Winner (startup)** | Demo non-komersial saja | Cadangan | Pilih kalau bundle Azure |

**Kenapa Cloudflare Pages menang:** untuk SPA statis, Vercel dan Cloudflare secara teknis setara, dan bandwidth unlimited Cloudflare tidak berarti apa-apa untuk trafik demo. Untuk demo interview, Vercel sempat menang tipis karena DX dan preview deploy-nya rapi, dan namanya paling dikenal. Begitu tujuannya startup, klausul non-commercial Vercel Hobby yang menentukan, dan Cloudflare tidak punya klausul itu.

### 5.2 API .NET 10 (container)

| | **Google Cloud Run** | **Azure Container Apps (Consumption)** | **Render Free** | **Koyeb Free** | Fly.io / Railway |
|---|---|---|---|---|---|
| Biaya | $0 dalam free grant | $0 dalam free grant | $0 | $0 | Tidak ada free tier yang berguna |
| Free grant / limit | Di Singapore dan Jakarta sekitar 128k vCPU-detik dan 257k GiB-detik, plus 2 juta request per bulan (request-based billing). 180k dan 360k hanya berlaku di region Tier 1. | 180k vCPU-detik, 360k GiB-detik, dan 2 juta request per bulan per subscription | 512 MB RAM, 0.1 CPU ⚠, 750 jam/bulan **dibagi ke semua service di workspace** | 1 instance per organisasi, 512 MB, 0.1 vCPU. Tidak lagi tampil di halaman pricing (2026-12-13) ⚠ | Fly: trial singkat untuk akun baru. Railway: $1/bulan. |
| Region dekat Supabase SG | ✅ Jakarta (`asia-southeast2`) / Singapore (`asia-southeast1`) | ✅ Southeast Asia (Singapore) | ✅ Singapore | ❌ Free hanya Frankfurt / Washington DC | Fly: SG ada (berbayar) |
| CPU saat request | 1 vCPU penuh atau lebih | 0.25 sampai 2 vCPU, bisa diatur | 0.1 CPU | 0.1 vCPU | n/a |
| Idle / cold start | Scale to zero. Cold start .NET beberapa detik. | Scale to zero. Cold start biasanya lebih lambat dari Cloud Run ⚠ (pengalaman umum, belum diukur). | Tidur setelah 15 menit. Bangun **sampai sekitar 1 menit**. | Tidur setelah 1 jam, tidak bisa dimatikan | n/a |
| Kartu kredit | Wajib (billing account) | Wajib (Azure account) | Tidak | Tidak | n/a |
| Risiko biaya | Ada kalau kebocoran trafik. Mitigasi: `max-instances=1` dan budget alert. | Sama. Mitigasi: max replicas 1 dan budget alert. | Nol | Nol | n/a |
| Catatan | Deploy langsung dari Dockerfile yang sudah ada | Cocok dengan "Cloud target: Azure" di CLAUDE.md | 0.1 CPU membuat .NET lambat start dan lambat JIT | Region jauh, sehingga setiap call PostgREST lintas benua. Ada laporan Koyeb diakuisisi Mistral (Feb 2026) ⚠, jadi syarat free tier bisa berubah. | n/a |
| **Peran** | **🏆 Winner** | **Cadangan 1 (jalur Azure)** | **Cadangan 2 (tanpa kartu)** | ❌ Dicoret | ❌ Dicoret |

**Kenapa Cloud Run menang:**
1. **Region.** Bisa Jakarta atau Singapore, satu region dengan Supabase. Ini faktor terpenting, karena satu pass scoring melakukan banyak read ke PostgREST.
2. **CPU nyata.** Instance dapat 1 vCPU saat melayani request, bukan 0.1. Startup .NET 10 dan pass scoring jadi beberapa kali lebih cepat.
3. **Cold start dalam hitungan detik**, bukan satu menit. Ini penting saat interviewer sedang menonton layar.
4. **Free grant jauh di atas kebutuhan demo.** Contohnya, demo dua jam per minggu dengan beberapa request per detik hanya memakai sebagian kecil dari sekitar 128k vCPU-detik.

**Kapan pilih Azure Container Apps:** kalau ingin cerita "deployed on Azure" di CV atau sedang interview di perusahaan .NET/Microsoft. CLAUDE.md juga menyebut Azure sebagai target cloud jangka panjang. Secara teknis bedanya kecil. Yang perlu diukur adalah cold start-nya.

**Yang tidak masuk tabel:** AWS Fargate/ECS Express Mode tidak punya jatah gratis ⚠, dan App Runner ditutup untuk pelanggan baru sejak 30 Apr 2026. Alibaba SAE hanya trial 3 bulan (bagian 7). MicroPod, host lokal yang selalu nyala tanpa kartu kredit, dievaluasi terpisah di [deployment-micropod-evaluation.md](deployment-micropod-evaluation.md).

### 5.3 AI service Python (container, berat)

| | **Google Cloud Run** | **Azure Container Apps** | **Hugging Face Spaces (Docker, CPU Basic)** | **Render Free** | **Koyeb Free** |
|---|---|---|---|---|---|
| RAM | Bisa diatur 1 sampai 2 GiB atau lebih (tetap dalam free GiB-detik) | Sampai 4 GiB per replica | 16 GB, 2 vCPU | 512 MB | 512 MB |
| Cocok untuk dependency LangChain + flashrank? | ✅ | ✅ | ✅ | ⚠ Kemungkinan OOM | ⚠ Kemungkinan OOM, dan slot gratis sudah dipakai API kalau API di sini |
| Region | Jakarta / Singapore | Southeast Asia | US/EU (tidak bisa pilih) | Singapore | Frankfurt / DC |
| Idle | Scale to zero | Scale to zero | Tidur setelah 48 jam | Tidur setelah 15 menit, bangun sekitar 1 menit | Tidur setelah 1 jam |
| SSE / streaming | ✅ (timeout request sampai 60 menit) | ✅ | ✅ | ✅ | ✅ |
| Kartu kredit | Wajib | Wajib | PRO $9/bulan | Tidak | Tidak |
| Catatan | Satu platform dengan API: satu billing, satu cara deploy | Satu platform dengan API kalau pilih jalur Azure | Membuat Docker Space sekarang butuh paket PRO ($9/bulan), walau hardware CPU Basic-nya gratis. Space harus private karena memegang secret. | 750 jam dibagi dengan API kalau API juga di Render | n/a |
| **Peran** | **🏆 Winner** | **Cadangan 1 (jalur Azure)** | ❌ Bukan lagi tanpa biaya | Cadangan tanpa kartu, risiko OOM | ❌ |

**Kenapa Cloud Run menang:** RAM bisa diatur sesuai kebutuhan nyata, region sama dengan DB dan API, dan satu platform dengan API. Tanpa kartu, tidak ada lagi pilihan gratis dengan RAM besar: Docker Space di Hugging Face sekarang butuh PRO, sehingga tersisa Render dengan 512 MB. Di AWS, Lambda belum dicek apakah muat untuk dependency berat dan chat SSE.

**Hasil ukur lokal (2026-11-22, PF-156):** image AI service (dengan model flashrank di dalamnya) berukuran 1.56 GB. Container memakai sekitar **404 MiB saat idle** dan butuh sekitar 15 detik dari start sampai `/health` menjawab, termasuk koneksi ke Postgres. RAM puncak saat chat belum diukur, karena butuh Gemini key dan data. Dengan idle 404 MiB, opsi 512 MB hampir pasti OOM begitu chat berjalan, jadi Render Free dan Koyeb Free tetap dicoret untuk AI service. Cloud Run dimulai dengan `--memory=2Gi`, lalu diturunkan ke `1Gi` kalau puncak di Cloud Run Metrics di bawah 700 MiB.

**Yang masih harus diukur:** RAM AI service saat chat/agent berjalan (runbook Langkah 2).

### 5.4 Database + Auth + Storage + Realtime

| | **Supabase Cloud Free** | Supabase Cloud Pro | Self-host Supabase di VM | Neon / Postgres lain |
|---|---|---|---|---|
| Biaya | $0 | $25/bulan | $0 sampai $6/bulan + waktu ops | $0 |
| Limit | DB 500 MB, Storage 1 GB, Egress 5 GB, 50k MAU, 2 project aktif, RAM 500 MB shared | Lebih besar dan tidak pernah pause | Tergantung VM. Supabase lokal saja sekitar 1 GB RAM. | Hanya Postgres |
| Pause | **Pause setelah 7 hari tidak aktif**, lalu harus di-resume manual dari dashboard | Tidak | Tidak | Scale to zero, bangun otomatis |
| Fitur yang dipakai app | Semua (Auth, Storage, Realtime, pgvector, PostgREST) | Semua | Semua, tapi ops berat | ❌ Tidak ada Auth, Storage, Realtime, PostgREST |
| **Peran** | **🏆 Winner** | Upgrade saat ada user sungguhan (bagian 1.3) | ❌ | ❌ |

Tidak ada pesaing nyata, karena app ini dibangun di atas Supabase. Pilih region **Singapore**. Database di cloud besar (Azure Database for PostgreSQL, AWS RDS, GCP Cloud SQL, Alibaba ApsaraDB RDS) hanya memberi Postgres, jadi Auth, Storage, dan Realtime harus dirakit sendiri.

### 5.5 Observability

| | **Grafana Cloud Free** | Observability bawaan platform (Cloud Logging/Trace, Azure Monitor) | Matikan saja |
|---|---|---|---|
| Biaya | $0 | $0 dalam free tier masing-masing ⚠ | $0 |
| Limit | Metrics 10k series, Logs 50 GB/bulan, Traces 50 GB/bulan, retensi 14 hari | Per platform | n/a |
| Kerja yang dibutuhkan | Ubah kode exporter ke OTLP HTTP lewat TLS dan set env OTLP (runbook Langkah 16) | Ganti exporter ke vendor | Matikan exporter (`OTEL_ENABLED=false`), cukup pakai log platform |
| Nilai demo | ✅ Tinggi: bisa menunjukkan trace lintas API → AI service → DB di Grafana | Sedang | Rendah |
| **Peran** | **🏆 Winner** | Cadangan | Minimal, dipakai saat baru live |

Untuk LLM tracing, tetap pakai **Langfuse Cloud Hobby** (gratis, sekitar 50k unit/bulan ⚠, retensi 30 hari). Tidak perlu di-host.

---

## 6. Perbandingan bundle (stack lengkap)

Stack dan harga tiap bundle ada di bagian 0. Tabel ini menilainya. Frontend tidak membedakan bundle, dan database tetap Supabase Cloud di semuanya. Skor adalah penilaian, bukan hasil pengukuran.

| Bundle | Latensi ke DB | Risiko RAM AI service | Usaha setup | Nilai cerita interview | **Skor (1–5)** |
|---|---|---|---|---|---|
| **A. GCP** 🏆 | ✅ Satu region | Rendah | Sedang, sebagian sudah selesai | "Serverless containers di GCP, satu region dengan DB" | **4.5** |
| **B. Azure** | ✅ Satu region | Rendah | Sedang sampai tinggi (lebih banyak konsep Azure) | "Azure", sesuai target jangka panjang | 4 |
| **C. AWS** | ✅ Satu region | Rendah | Sedang (Lightsail) sampai tinggi (ECS) | "AWS" | 3 |
| **D. Alibaba** | ✅ Satu region | Rendah | Sedang sampai tinggi | Rendah, kecuali melamar ke pengguna Alibaba | 2.5 |
| **E. Tencent** | ✅ Satu region | Rendah di paket 4 GB | Sedang (ops sendiri) | Rendah, kecuali melamar ke pengguna Tencent | 3 |
| **F. Tanpa kartu** | ✅ Satu region | **Tinggi** (512 MB) | Sedang | "Bisa di-deploy gratis" | 2 |
| **G. Satu VPS** | ✅ Satu region | Rendah di paket 4 GB | Sedang (TLS, update, restart sendiri) | "Bisa ops sendiri" | 3.5 |

Untuk Bundle D (versi VPS), E, dan G, butuh domain sendiri supaya API bisa memakai HTTPS. Oracle Cloud Always Free (VM ARM gratis) sempat dipertimbangkan, tapi dicoret. Limit-nya dipotong setengah pada pertengahan 2026, dan region Singapore sering "out of capacity".

**Winner: Bundle A.** Bundle ini satu-satunya yang sekaligus $0 untuk demo, satu region, CPU dan RAM cukup, dan sebagian pekerjaannya sudah selesai. Bundle B adalah alternatif yang sah kalau label "Azure" lebih bernilai bagi interview yang dituju. Bundle G layak kalau ingin nol cold start dan rela membayar beberapa dolar per bulan. Bundle F sekarang lemah, karena AI service tidak punya tempat gratis dengan RAM yang cukup.

### Sampai kapan gratisnya

Dicek 2026-11-22 dan 2026-11-23, Alibaba 2026-12-12. Jatah gratis bulanan yang dipakai Bundle A dan B **tidak punya tanggal kedaluwarsa**. Yang kedaluwarsa hanya kredit sign-up, dan kredit itu tidak dibutuhkan.

| | Kredit sign-up | Jatah container bulanan |
|---|---|---|
| **GCP (A)** | $300, berlaku **90 hari** atau sampai habis. Setelah trial, billing account ditutup dan resource dihentikan kecuali di-upgrade ke akun berbayar (ada masa pulih 30 hari). | Free Tier Cloud Run, **tanpa batas waktu**, reset tiap bulan, tetap berlaku setelah upgrade. Dihitung gabungan per billing account. Jakarta dan Singapore adalah Tier 2, jadi jatahnya sekitar 128k vCPU-detik, 257k GiB-detik, dan 2 juta request. |
| **Azure (B)** | $200, berlaku **30 hari**. Layanan "free 12 bulan" tidak mencakup Container Apps. | Free grant Container Apps Consumption (jatah sama dengan GCP), **tanpa batas waktu**, reset per bulan kalender, per subscription. Untuk Dedicated plan belum terkonfirmasi. |
| **AWS (C)** | Free plan, kredit sampai $200 ($100 di awal), berlaku **6 bulan** atau sampai habis. Setelah itu akun **ditutup** kecuali di-upgrade. Dokumen resmi tidak konsisten soal masa kredit (6 atau 12 bulan), cek halaman Credits di akunmu. | Tidak ada jatah gratis untuk Fargate dan Lightsail container. Lambda punya jatah tetap 1 juta request dan 400k GB-detik per bulan. |
| **Alibaba (D)** | Kredit ECS sekitar $90 untuk 3 bulan ⚠. Setiap produk hanya bisa di-trial satu kali per orang atau organisasi. | Tidak ada. SAE hanya trial satu kali selama 3 bulan (bagian 7). |
| **Tencent (E)** | Trial 3 bulan untuk produk yang belum pernah dipakai. | Tidak diverifikasi untuk container. |

Jadi, setelah masa trial GCP atau Azure habis, upgrade ke akun berbayar dan biarkan kartu tetap terpasang. Tagihan tetap $0 selama pemakaian di bawah jatah bulanan. Risikonya hanya kalau pemakaian melewati jatah, dan mitigasinya tetap `max-instances=1` / max replicas 1 plus budget alert.

### Pekerjaan wajib apa pun platformnya

Review plan lama menemukan delapan hal yang berlaku untuk semua opsi: health check yang bergantung ke localhost, exporter OTel, matriks env var, koneksi pooler Postgres, model flashrank yang diunduh saat runtime, setting Auth di Supabase Cloud, data demo sintetis, dan ritual sebelum demo. Semuanya sekarang menjadi langkah di runbook: Langkah 1 (perubahan kode, dikerjakan di PR #130), 3c (Auth), 7 dan 8 (env var), 11 (data sintetis), dan 14 (ritual).

---

## 7. Evaluasi Alibaba Cloud

> **Dicek:** 2026-12-12 lewat web search. Dokumentasi Alibaba sendiri tidak konsisten antarhalaman (versi lama dan baru, situs internasional dan China), jadi angka bertanda ⚠ wajib dicek di konsol sebelum dipakai.
> **Kriteria:** sama dengan bagian 2. Gratis tanpa batas waktu, satu region dengan Supabase Singapore, dan cukup kuat untuk API .NET serta AI service.

**Kesimpulan: Bundle D (Alibaba) tidak bisa $0.** Alibaba tidak punya jatah container gratis bulanan yang tanpa batas waktu. Yang tersedia hanya trial satu kali untuk akun baru, dan setelah itu setiap detik container dibayar penuh. Alibaba masih berguna di dua tempat: sebagai host VPS, dan Qwen sebagai provider LLM tambahan.

| Lapisan | Padanan di Alibaba | Biaya dan batas gratis | Penilaian |
|---|---|---|---|
| API .NET dan AI service (container) | Serverless App Engine (SAE), padanan terdekat Cloud Run dan Container Apps | Trial 4.320.000 CU untuk akun baru, berlaku **3 bulan**, dan harus diklaim sebelum SAE diaktifkan. Setelah itu bayar penuh. Singapore dan Jakarta sekitar $0,00064 per vCPU-menit dan $0,00016 per GiB-menit ⚠. | ❌ Gagal syarat $0 setelah 3 bulan. Teknisnya cocok: region Jakarta dan Singapore ada, dan bisa scale to zero. |
| API .NET dan AI service (function) | Function Compute 3.0 dengan custom container | Jatah gratis bulanan lama (400k GB-detik dan 1 juta call) **dihapus sejak 31 Des 2022**. Yang tersisa trial satu kali untuk akun baru ⚠. Sumber tidak sepakat soal jumlah dan masa berlakunya. | ❌ Gagal syarat $0. Belum dicek apakah image AI service yang berat dan chat SSE cocok dengan model function. |
| VPS | Simple Application Server, Jakarta atau Singapore | 1 GB $4,50, 2 GB $9 sampai $15, 4 GB $19 per bulan (dicek 2026-12-13). AI service butuh paket RAM 2 GB atau lebih. | ✅ Layak, tapi lebih mahal dari VPS Tencent di ukuran yang sama. |
| LLM | Model Studio (Qwen), punya endpoint kompatibel OpenAI | Free quota untuk user baru, **hanya region Singapore**, berlaku **90 hari**, sekitar 1 juta token per model ⚠. Wajib verifikasi identitas. Fitur "Free Quota Only" bisa dinyalakan supaya layanan berhenti saat kuota habis. | Sedang. Bagus sebagai provider ketiga, tapi tidak menggantikan Gemini free tier yang tanpa batas waktu. |
| Database, Auth, Storage, Realtime | ApsaraDB RDS for PostgreSQL dan OSS, dirakit sendiri | Tidak membawa Auth, Realtime, dan PostgREST. | ❌ Masalahnya sama dengan AWS dan Azure. Supabase tetap dipakai. |
| Frontend | OSS dan CDN | Bayar per GB ⚠ | ❌ Cloudflare Pages dan Vercel gratis. |
| Akun dan kredit sign-up | Free trial akun baru | Kredit ECS sekitar $90 untuk 3 bulan, menurut review Oktober 2026 ⚠. Wajib kartu. Setiap produk hanya bisa di-trial satu kali per orang atau organisasi, dan membuat akun kedua menggugurkan hak trial. | Kredit trial bukan dasar rencana ini. |

Region Jakarta sering disebut sebagai keunggulan Alibaba, tapi GCP juga punya Jakarta (`asia-southeast2`). Lagi pula, yang penting di sini adalah jarak ke Supabase Singapore, bukan ke Jakarta. Jadi keunggulan region itu tidak mengubah pilihan.

Untuk cerita interview, nilai Alibaba rendah kecuali kamu melamar ke perusahaan yang memakai Alibaba Cloud. Untuk kasus itu, cukup jalankan Bundle D versi VPS di Simple Application Server, atau tambahkan Qwen sebagai provider di AI service.

---

## Lampiran: gap analysis stack AI engineering umum vs project ini

> **Sumber pembanding:** [ai-engineering-field-guide](../../../ai-engineering-field-guide/README.md), terutama [role/02-skills.md](../../../ai-engineering-field-guide/role/02-skills.md) (6.964 job description, delapan scrape Februari sampai Agustus 2026), [role/07-trends.md](../../../ai-engineering-field-guide/role/07-trends.md), [interview/03-get-hired.md](../../../ai-engineering-field-guide/interview/03-get-hired.md), [interview/questions/04-ai-system-design.md](../../../ai-engineering-field-guide/interview/questions/04-ai-system-design.md), dan [portfolio/06-common-mistakes.md](../../../ai-engineering-field-guide/portfolio/06-common-mistakes.md). Persentase adalah share dari seluruh 6.964 job, kecuali tertulis "AI-first" (4.874 job). Field guide sendiri menyebut persentase skill sebagai batas bawah.
> **Sumber status:** kode di repo ini, dicek 2026-11-23. Baris MCP dan rate limiting diperbarui 2026-12-13. [docs/STATUS.md](../STATUS.md) sebagian sudah usang, misalnya masih menulis bahwa MCP server belum ada, padahal [mcp_server.py](../../services/ai-service/app/mcp_server.py) sudah ada.
> **Prioritas:** Tinggi = sering diuji di interview atau menjadi risiko begitu app dipublikasikan. Sedang = berguna, tapi bisa menyusul. Rendah = sengaja dilewati atau nilainya kecil untuk cerita interview.

| Kategori | Komponen umum di AI engineering | Seberapa umum (field guide) | Status di kita | Bukti di repo | Gap dan saran | Prioritas |
|---|---|---|---|---|---|---|
| Data | Vector database dan embeddings | Vector databases 1.647 job (23,6%), PostgreSQL 775 (11,1%), Pinecone 510 (7,3%), Weaviate 359 (5,2%). Embeddings 22,9% dari AI-first. | Ada | pgvector di Supabase, embedding Gemini atau OpenAI yang bisa dipilih lewat env, backfill script, index `ivfflat` ([migrasi](../../supabase/migrations/20260606000001_transaction_embeddings.sql)). | Tidak ada gap fungsional. Siapkan jawaban trade-off "pgvector vs database vektor khusus", dan kapan pindah dari `ivfflat` ke `hnsw` (migrasi sendiri menyebut sekitar 100 ribu baris). | Rendah |
| Data | Hybrid search dan reranking | Tidak diukur sendiri. Field guide mencatat RAG di 39,8% job, dan "retrieval quality" sebagai topik desain. | Ada | Vector, full-text, dan hybrid RRF. Reranker FlashRank lokal. Benchmark 24 Juli: vector (MRR@5 0,771) mengalahkan hybrid (0,750), jadi default tetap vector. | Gap kecil: chunking sentence-window dan auto-merging untuk statement masih ditunda (PF-AI006-PART2). Bukti benchmark sendiri adalah nilai jual. | Rendah |
| Model | API provider LLM | LLMs 62,2%, OpenAI API 15,2%, Anthropic API 14,4%. Bedrock 6,2%, Vertex AI 5,5%. | Ada | Provider Gemini dan Anthropic di belakang satu abstraksi (`providers/factory.py`), embedding OpenAI, `litellm` tersedia. | Tidak ada gap besar. OpenAI hanya dipakai untuk embedding, jadi cerita "multi-provider" sudah terpenuhi lewat Gemini, Anthropic, dan OpenAI. | Rendah |
| Model | Prompt engineering, versioning, structured output | Prompt engineering 34,7% (skill dengan kenaikan tercepat). Function calling 14,3% (Agustus). | Sebagian | Structured output dipaksa lewat JSON schema (Gemini) dan `tool_use` (Anthropic). Prompt punya konstanta versi (`legacy-categorizer-v1`, `jev-categorizer-v1`, `superbank_v1`). | Versi prompt hanya konstanta di kode. Tidak ditemukan pemakaian prompt registry atau Langfuse Prompt Management ⚠. Saran: pindahkan prompt utama ke registry bila PF-AI012b butuh eval per versi prompt. | Sedang |
| Orkestrasi | Framework agent (LangChain, LangGraph) | LangChain 22,0%, LangGraph 13,8% (naik dari 7,4% ke 17,2%). Keduanya sering berpasangan: 700 job meminta keduanya. | Ada | Advisor LangGraph dengan empat tool, batas jumlah call dan timeout, dan fallback ([financial_advisor.py](../../services/ai-service/app/agents/financial_advisor.py)). Dependency dibatasi `<1.0` dengan alasan tertulis di accepted-risks (PF-147). | Advisor mengembalikan reply fallback di model Gemini 3 (thought signature hilang di `langchain-google-genai`, tercatat di STATUS). Itu gap kualitas nyata untuk demo, bukan hanya gap fitur. | Sedang |
| Orkestrasi | Framework lain: LlamaIndex, CrewAI, AutoGen, Semantic Kernel, DSPy | LlamaIndex 8,3%, CrewAI 6,7%, AutoGen 5,3%, Semantic Kernel 3,2%, DSPy 0,8%. | Sebagian | `smolagents` untuk categorizer agent, bukan salah satu framework di kolom kiri. | Field guide: framework dipasang berlapis, dan multi-agent hanya masuk akal bila pemisahan peran mempermudah evaluasi. Tidak perlu mengejar semuanya. Satu catatan: Semantic Kernel adalah framework agent Microsoft untuk .NET, relevan kalau melamar ke perusahaan .NET. | Rendah |
| Orkestrasi | Tool calling dan MCP | MCP 14,1% (9,9% sampai 17,6%, naik stabil), function calling 14,3%. | Ada, dengan gap kecil | MCP server FastMCP dengan empat tool, di-mount di `/mcp`. Advisor memanggil empat tool lewat API .NET. | Celah `/mcp` tanpa auth sudah ditutup di PR #130 (runbook Langkah 1c): `/mcp` mati kecuali dinyalakan, dan tetap butuh API key internal. Gap kecil: query tool MCP langsung ke Postgres masih melewati RLS ([mcp_server.py](../../services/ai-service/app/mcp_server.py)), jadi biarkan mati di cloud. Selain itu, tanggal dari user masuk ke prompt, bukan ke input tool terstruktur (STATUS). | Tinggi |
| Orkestrasi | Memori agent dan percakapan | Interview: "Design ChatGPT's cross-conversation memory". | Sebagian | `MemorySaver` di proses ([financial_advisor.py:143](../../services/ai-service/app/agents/financial_advisor.py#L143)). Frontend chat tidak mengirim riwayat. | Memori hilang saat restart dan tidak dibagi antar instance. Di Cloud Run yang scale to zero ini terjadi terus. Saran: checkpointer berbasis Postgres (Supabase) dengan kunci user dan session. | Sedang |
| Kualitas | Evaluasi (eval harness, LLM-as-judge, golden dataset) | 59,7% job AI-first menuntut skill evaluasi. LLM evaluation 30,9%, guardrails 17,9%. Disebut sebagai pembeda utama kandidat. | Ada, kuat | Ekstraksi (row F1 dan akurasi field), kategorisasi, retrieval (MRR), faithfulness (RAGAS dan versi tulis sendiri), numeric accuracy, dan injection (offline dan live). | Eval masih manual dan di luar CI (PF-AI012b sudah direncanakan). Eval numeric formal masih ditunda karena kuota. Field guide: "CI menjalankan tes dan eval kecil" sebagai tanda repo yang matang. Prioritaskan eval kecil yang murah di CI dan gerbang upgrade model. | Tinggi |
| Kualitas | Observability LLM dan tracing | Observability 24,5% (AI-first), 22,2% (semua job). Langfuse, LangSmith, dan Guardrails naik dari 26,7% ke 30,1%. | Ada | OpenTelemetry ke Prometheus, Loki, Tempo, Grafana. Langfuse mencatat biaya, latensi, dan token per call. | Tidak ditemukan pemakaian Langfuse dataset, score, atau experiment ⚠, jadi trace belum terhubung ke eval. Field guide menyarankan log: request ID, model, versi prompt, sumber retrieval, tool call, error validasi, latensi, token, biaya, feedback. Di cloud, exporter OTel perlu diubah (runbook Langkah 1b dan 16). | Sedang |
| Kualitas | Guardrails, keamanan, dan PII | Guardrails 17,9% (AI-first, naik dari 10,2% ke 15,2% di eval tooling). Interview: prompt injection, data leakage, tool execution yang tidak aman. | Ada | Scanner injection berbasis regex (Inggris dan Indonesia), OutputGuard untuk kebocoran prompt, PII masker, RLS per owner, eval injection dengan holdout set. | Sengaja tidak berbasis model (deterministik, tanpa latensi). Gap: tidak ada classifier berbasis model sebagai lapisan kedua, dan belum ada allowlist eksplisit untuk eksekusi tool. Siapkan jawaban "kenapa regex dan apa batasnya". | Sedang |
| Kualitas | Human-in-the-loop dan feedback flywheel | Interview: "data flywheel" adalah salah satu tujuh pola Eugene Yan. DoorDash: evaluation flywheel. | Belum | Tidak ada UI feedback untuk jawaban AI. | Sudah direncanakan: PF-AI011 (persetujuan sebelum categorizer menulis) dan PF-AI011b (koreksi user menjadi test case baru). Nilai interviewnya tinggi karena menghubungkan eval dengan data nyata. | Sedang |
| Operasi | Pelacakan dan kontrol biaya | Interview: "cost awareness is a superpower", contoh pemangkasan 70% biaya OpenAI yang berujung tawaran kerja. | Sebagian | `estimate_cost_usd` dan `estimate_embed_cost_usd` di [observability.py](../../services/ai-service/app/observability.py), biaya per call masuk Langfuse. Aturan di `.claude/rules/ai-service.md`: Haiku untuk klasifikasi sederhana, Sonnet untuk ekstraksi. | Belum ada batas anggaran per user atau per fitur, dan belum ada ringkasan "biaya per jawaban". Sudah direncanakan di PF-AI012b. Latih estimasi di interview: pengguna × query × token. | Tinggi |
| Operasi | Caching (cache respons, semantic cache, prompt caching) | Interview: caching dan model tiering muncul di hampir semua jawaban "optimalkan 1 juta query/hari". | Belum | Hanya cache TTL 5 menit untuk vocabulary kategori ([vocabulary.py](../../services/ai-service/app/services/vocabulary.py)). | Tidak ada cache respons LLM, semantic cache, atau prompt/context caching di Gemini atau Anthropic. Sudah direncanakan di PF-AI012. Mulai dari yang paling murah: prompt caching bawaan provider. | Tinggi |
| Operasi | Routing model, gateway, fallback antar provider | Uber GenAI Gateway (PII redactor, 60+ use case). Interview: model routing dan tiering. | Sebagian | Pilihan provider statis lewat `AI_PROVIDER`, override per request hanya di portfolio review. `litellm` ada di dependency. | Tidak ada routing dinamis berdasarkan tugas atau biaya, dan tidak ada failover otomatis ke provider lain saat kuota habis (eval sempat berhenti karena kuota). Cukup router sederhana: model murah untuk klasifikasi, model kuat untuk ekstraksi. | Sedang |
| Operasi | Rate limiting, kuota, dan pencegahan abuse | Interview klasik: "Design a rate limiter". Interview AI: cost blowup sebagai failure mode. | Sebagian | Batas per user per menit dan per hari untuk route yang memakai kuota LLM, lewat middleware bawaan ASP.NET Core ([AiRateLimiting.cs](../../apps/api/src/PersonalFinance.Api/Extensions/AiRateLimiting.cs), PF-157). Counter disimpan di memori, cukup untuk satu instance (`max-instances=1`). | Batas jumlah request sudah ada, tapi belum ada batas token atau biaya harian per user (lihat baris kontrol biaya). Counter harus pindah ke store bersama kalau API berjalan lebih dari satu instance. | Sedang |
| Operasi | Pipeline ingestion async (queue, worker, event-driven) | Interview: "process 10K user uploads/month", real-time vs batch. Redis dan Celery adalah jawaban umum. | Belum | Tidak ada worker atau route webhook. Parse PDF berjalan sinkron lewat panggilan langsung API ke AI service. | PF-S11 (alur webhook) belum dibangun. Opsi $0: Supabase Queues atau Database Webhook ke endpoint AI service. Untuk demo, sinkron sudah cukup, tapi siapkan jawaban "bagaimana ini scale". | Sedang |
| Operasi | Streaming respons | Disebut sebagai bagian standar desain chatbot. | Ada | SSE di `/ask/stream`, dengan penanganan `event: error` bila output ditolak guard. | Tidak ada gap. | Rendah |
| Platform | Container, CI/CD, deployment | CI/CD 2.560 (36,8%), Docker 1.700 (24,4%). | Ada | Docker Compose, `ci.yml` (build, test, lint, pytest, gitleaks), dan [deploy.yml](../../.github/workflows/deploy.yml) ke Cloud Run lewat Workload Identity Federation tanpa kunci JSON. | Eval AI belum menjadi gerbang CI. Tidak ada scan container atau SAST (hanya gitleaks dan Dependabot). | Sedang |
| Platform | Infrastructure as Code (Terraform) | Terraform 8,1% (AI-first) dan 16,7% (AI-support). | Belum | Tidak ada folder IaC. | Rencana sudah didiskusikan (Terraform untuk GCP, Supabase, frontend host, Grafana) tapi plan-nya belum dibuat. | Sedang |
| Platform | Kubernetes | 1.666 job (23,9%). Lebih tinggi di peran platform (31,0% di AI-support). | Belum | Deployment memakai Cloud Run. | Sengaja dilewati untuk demo $0. Cukup siapkan jawaban "kenapa Cloud Run, dan kapan saya pindah ke Kubernetes". | Rendah |
| Platform | Platform AI milik cloud (Bedrock, Vertex AI, SageMaker, Azure OpenAI) | Bedrock 6,2%, Vertex AI 5,5%, SageMaker 5,3%. AWS 40,3%, Azure 29,6%, GCP 27,4%. | Belum | Gemini API langsung dengan free tier. | Pindah ke Vertex AI adalah langkah natural di GCP, dan relevan dengan masalah data free tier Gemini yang boleh dipakai untuk training (PF-149). Pertimbangkan bila data nyata akan dipakai. | Rendah |
| Model | Fine-tuning dan ML klasik (PyTorch, scikit-learn, Hugging Face) | Fine-tuning 24,8% (AI-first), tapi hanya 3,6% sebagai tanggung jawab utama. PyTorch 19,5%. Stack integrator 88,0% vs stack trainer 30,4% dan turun. | Belum | Tidak ada. Jev (model kecil untuk kategorisasi) opt-in. | Field guide: fine-tuning itu opsional bagi kebanyakan AI engineer, fokus ke RAG dan agent dulu. Cukup siapkan jawaban "kapan tidak fine-tune". Satu ide murah: baseline scikit-learn untuk kategorisasi sebagai pembanding eval (portfolio guide menekankan baseline). | Rendah |
| Model | Serving model sendiri (vLLM, Triton, GPU) | Inference dan serving di AI-first turun dari 19,8% ke 9,9%. | Belum | Tidak ada, semua lewat API. | Tidak perlu. Peran AI infra khusus belum muncul di data. | Rendah |
| Aplikasi | Full-stack: Python, FastAPI, React, TypeScript | Python 70,8%, TypeScript 19,3%, React 1.033 (14,8%), FastAPI 680 (9,8%). 22,6% AI-first role butuh frontend dan backend sekaligus. | Ada | FastAPI, React 18, TypeScript, .NET 10 sebagai API. | Tidak ada gap. Stack ini sudah full-stack di atas rata-rata. | Rendah |
| Aplikasi | Alat coding AI (Claude Code, Cursor, Copilot) | 7,6% naik ke 12,8% (Agustus), 15,5% di peran AI-support. Interview: cara kamu mengarahkan dan memverifikasi alat AI. | Ada | Workflow repo sudah memakai Claude Code dengan skill, rules, dan plan. | Nilai jual: tunjukkan bagaimana hasil AI diverifikasi (rules, eval, tes), bukan hanya bahwa alatnya dipakai. | Rendah |

**Lima gap yang paling layak dikerjakan sebelum interview atau go public:**

1. ✅ **Amankan `/mcp`.** Ini dulu satu-satunya gap yang bisa membocorkan data begitu service AI dibuka ke internet. Sudah ditutup di PR #130.
2. **Batas biaya per user.** Rate limit per user sudah ada (PF-157). Yang tersisa adalah batas token atau biaya, supaya kunci LLM tidak bisa dihabiskan satu user.
3. **Eval kecil di CI dan gerbang upgrade model** (PF-AI012b). Eval adalah pembeda utama kandidat di field guide, dan kita sudah punya harness-nya.
4. **Caching** (PF-AI012). Pertanyaan interview tentang biaya dan latensi hampir selalu berujung ke sini.
5. **Memori agent yang persisten.** Tanpa ini, advisor di Cloud Run yang scale to zero kehilangan sesi.

Yang sengaja dibiarkan: fine-tuning, Kubernetes, serving model sendiri, dan framework multi-agent lain. Data field guide menunjukkan semuanya bukan inti peran integrator yang sedang tumbuh.

---

## Sumber

Dicek 2026-11-21 sampai 2026-11-23, kecuali Alibaba (2026-12-12) dan sumber harga bundle (2026-12-13).

- Harga bundle (2026-12-13): [Cloud Run pricing](https://cloud.google.com/run/pricing), [Azure Retail Prices API](https://prices.azure.com/api/retail/prices), [AWS Price List API](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/index.json), [AWS Lightsail pricing](https://aws.amazon.com/lightsail/pricing/), [Alibaba SAS pricing](https://www.alibabacloud.com/en/product/swas/pricing), [Tencent Lighthouse billing](https://www.tencentcloud.com/document/product/1103/47794), [Tencent free tier](https://www.tencentcloud.com/act/pro/FreeTier), [DigitalOcean pricing](https://www.digitalocean.com/pricing/droplets), [Hetzner regular performance](https://www.hetzner.com/cloud/regular-performance/), [Biznet Gio pricelist](https://www.biznetgio.com/pricelist)
- Vercel Hobby: [vercel.com/docs/plans/hobby](https://vercel.com/docs/plans/hobby), [Fair use guidelines](https://vercel.com/docs/limits/fair-use-guidelines.md), [Functions limitations](https://vercel.com/docs/functions/limitations)
- Cloudflare: [Workers vs Pages compatibility matrix](https://developers.cloudflare.com/workers/static-assets/compatibility-matrix), [Migrate from Pages](https://developers.cloudflare.com/workers/static-assets/migrate-from-pages/)
- Google Cloud Run: [Cloud Run pricing](https://cloud.google.com/run/pricing), [Free Trial FAQs](https://cloud.google.com/signup-faqs?hl=en), [Free features and trial offer](https://docs.cloud.google.com/free)
- Azure Container Apps: [Billing](https://learn.microsoft.com/azure/container-apps/billing), [Pricing](https://azure.microsoft.com/pricing/details/container-apps/), [Free account FAQ](https://azure.microsoft.com/free/free-account-faq)
- AWS: [Free Tier FAQs](https://aws.amazon.com/free/faqs/), [Free Tier credits and 6-month free plan](https://aws.amazon.com/about-aws/whats-new/2025/07/aws-free-tier-credits-month-free-plan), [App Runner availability change](https://docs.aws.amazon.com/apprunner/latest/dg/apprunner-availability-change.html)
- Alibaba Cloud: [SAE billing](https://www.alibabacloud.com/help/en/sae/product-overview/billing-new), [SAE pay-as-you-go](https://www.alibabacloud.com/help/en/sae/product-overview/pay-as-you-go), [Function Compute 3.0 billing](https://www.alibabacloud.com/help/en/functioncompute/fc-3-0/product-overview/billing-overview-of-fc), [Simple Application Server pricing](https://alibabacloud.com/help/en/simple-application-server/product-overview/pricing-of-resource-plans), [Model Studio free quota](https://www.alibabacloud.com/help/en/model-studio/new-free-quota), [Free trial](https://intl.aliyun.com/campaign/free-trial), [review Oktober 2026](https://theproofdesk.com/alibaba-cloud-review) ⚠
- Render: [Deploy for Free](https://render.com/docs/free), [Regions](https://render.com/regions)
- Koyeb: [Pricing FAQ](https://www.koyeb.com/docs/faqs/pricing), [Scale to zero](https://www.koyeb.com/docs/run-and-scale/scale-to-zero), [Pricing](https://koyeb.com/pricing)
- Fly.io: [Discontinued plans](https://fly.io/docs/about/discontinued-plans/)
- Railway: [Free plan](https://docs.railway.com/pricing/free-plan), [Free trial](https://docs.railway.com/pricing/free-trial)
- Oracle Always Free: [Always Free resources](https://docs.oracle.com/iaas/Content/FreeTier/resourceref.htm), [InfoQ: free tier limits cut (Jul 2026)](https://infoq.com/news/2026/07/oracle-cloud-free-tier-limits/)
- Hugging Face Spaces: [Spaces overview](https://huggingface.co/docs/hub/spaces-overview), [Spaces hardware](https://huggingface.co/docs/hub/main/spaces-gpus), [Forum: CPU Basic quota](https://discuss.huggingface.co/t/cpu-basic-quota-limit-with-only-one-space/180646)
- Supabase: [Free project pausing](https://supabase.com/kb/faqs/platform/free-project-pausing), [Pricing](https://supabase.com/pricing)
- Grafana Cloud: [Free tier](https://grafana.com/products/cloud/free-tier), [Pricing](https://grafana.com/pricing/)
- Langfuse: [Pricing](https://langfuse.com/pricing)
