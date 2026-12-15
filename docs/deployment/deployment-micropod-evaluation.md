# Evaluasi MicroPod: host container lokal Indonesia

> **Status:** evaluasi awal, belum ada keputusan. Dibuat 2026-12-12 dari [PF-159](../../plans/backlog/PF-159-micropod-hosting-gate-trial-todo.md). Fakta vendor dicek 2026-11-28.
> **Pertanyaan:** apakah MicroPod bisa menggantikan Cloud Run untuk API .NET dan AI service di demo interview?
> **Konteks:** frontend tetap di Vercel dan database di Supabase Cloud Free Singapore. Perbandingan cloud lain dan keputusan hosting ada di [deployment-comparison.md](deployment-comparison.md).

## Kesimpulan sementara

**Menarik, tapi belum bisa dipercaya.** MicroPod menawarkan satu hal yang tidak dimiliki Bundle A: container yang selalu nyala, sehingga tidak ada cold start saat interviewer menonton layar. Harganya juga sangat murah, sekitar Rp30.000 sampai Rp50.000 per bulan untuk dua container. Masalahnya, hampir semua yang kita tahu adalah klaim di homepage. Dokumentasi, syarat layanan, kebijakan privasi, badan hukum, dan review tidak ditemukan.

Karena itu, keputusannya bergantung pada trial dengan container probe yang hanya berisi nilai dummy (PF-159). Kalau keenam gerbang lolos, demo pindah ke MicroPod. Kalau tidak, demo jalan di Cloud Run lewat PF-156. Sampai trial selesai, **Bundle A (Cloud Run) tetap pilihan utama**.

## Yang diketahui dan seberapa yakin

| Pernyataan | Sumber | Status |
|---|---|---|
| Paket Starter Rp10.000 (1 vCPU, 1 GB RAM, 2 GB storage), Standard Rp20.000 (2/2/4), Pro Rp40.000 (4/4/8) per bulan. Ditagih per jam dari saldo prabayar. | Homepage MicroPod | Klaim vendor |
| "vCPU Dedicated", "Bandwidth IIX", custom Docker image, HTTPS dan custom domain gratis, persistent volume, snapshot, web terminal | Homepage dan FAQ | Klaim vendor |
| Server di Jakarta dan Yogyakarta. Satu bagian lain menyebut Jakarta dan Singapore. | Homepage dan FAQ | Klaim vendor, tidak konsisten |
| Top-up lewat QRIS, virtual account, atau GoPay (Midtrans) | FAQ | Klaim vendor |
| Private registry, env var dan secret, private network, deploy API, syarat layanan, kebijakan privasi, badan hukum, SLA | Tidak ditemukan di homepage maupun footer | Tidak diketahui |

## Dibandingkan dengan pilihan lain

| Kriteria | **MicroPod** | **Cloud Run (Bundle A)** | **VPS apa pun (Bundle G)** |
|---|---|---|---|
| Biaya per bulan | Rp30.000 (Starter untuk API, Standard untuk AI) sampai Rp50.000 (Pro untuk AI) | $0 dalam jatah gratis | $6 sampai $24 untuk 4 GB (dicek 2026-12-13) |
| Cold start | Tidak ada (selalu nyala) | Beberapa detik | Tidak ada |
| Jarak ke Supabase Singapore | Jakarta ke Singapore, belum diukur | Satu region | Satu region kalau pilih Singapore |
| Kartu kredit | Tidak perlu (QRIS, VA, GoPay) | Wajib | Wajib |
| Ops | Panel terkelola, tanpa urus OS | Terkelola penuh | Urus sendiri: TLS, update, restart |
| Deploy dari CI | Belum diketahui | Sudah ada (`deploy.yml`, Workload Identity Federation) | Bisa lewat SSH |
| Kepercayaan vendor | Rendah sampai terbukti | Tinggi | Tinggi |
| Nilai cerita interview | "Memilih host lewat gerbang terukur, bukan tebakan" | "Serverless container di GCP" | "Bisa ops sendiri" |

## Risiko utama

1. **Secret di vendor yang belum terverifikasi.** API dan AI service memegang connection string database, signing secret, dan API key LLM. Itu sebabnya tidak ada secret asli yang boleh masuk ke MicroPod sebelum gerbang lolos.
2. **Tidak ada syarat layanan atau badan hukum.** Kalau syarat layanan tidak ada, atau isinya membolehkan vendor membaca dan memakai ulang data pelanggan, hasilnya otomatis NO-GO.
3. **Latensi berlipat.** Satu pass scoring Journey membuat banyak call berurutan ke database. Jarak Jakarta ke Singapore ikut terkali di setiap call, jadi satu sampel latensi saja tidak cukup.
4. **Demo mati diam-diam.** Saldo prabayar bisa habis dan pull token registry bisa kedaluwarsa sebelum interview.
5. **"vCPU dedicated" tidak bisa dibuktikan dengan satu benchmark.** Yang bisa diukur hanya apakah dua worker benar-benar berjalan paralel.

## Enam gerbang trial

Probe adalah container Python kecil yang hanya memegang nilai dummy. Skrip pemeriksa mengubah jawabannya menjadi `PASS`, `FAIL`, atau `NOT_EVALUATED`. Sesuatu yang tidak diukur tidak pernah dihitung lolos.

| Gerbang | Yang dicek | Kalau gagal |
|---|---|---|
| G1 Image, env, secret, port | Nilai biasa, secret, dan port 7208 sampai utuh. Image ditarik dari registry **privat**. | Trial dihentikan |
| G2 Private network | Probe A menjangkau probe B lewat alamat internal 10 dari 10 kali, dan probe B tidak punya alamat publik | Trial dihentikan |
| G3 Streaming dan request panjang | 10 server-sent event tiba satu per detik, dan request 120 detik tidak terputus | Selesaikan trial, lalu pindah ke Cloud Run |
| G4 Latensi | p95 maksimal 60 ms (TCP ke pooler), 500 ms (HTTPS Supabase), dan 1500 ms (HTTPS Gemini), tanpa sampel gagal | Sama |
| G5 Resource | x86_64, batas memori minimal 90% dari paket, 70% bisa ditulis, dan 2 worker menghasilkan minimal 1,4 kali kerja 1 worker | Sama |
| G6 Operasi | Pod restart sendiri setelah crash, log terlihat, syarat layanan ada, support menjawab, dan perilaku saat saldo habis jelas | Sama |

**Aturan GO:** G1 sampai G5 lolos di ketiga run (pagi, malam 19:00 sampai 22:00 WIB, dan hari lain), G6 lolos di run pertama, dan semua item manual M1 sampai M9 lolos. Selain itu NO-GO. Batasnya ditetapkan sebelum pengukuran. Kalau ada yang diubah setelah melihat hasil gagal, nilai lama, nilai baru, dan alasannya wajib dicatat.

Biaya trial sekitar Rp42 per jam untuk dua probe, jadi trial 48 jam kira-kira Rp2.000 di harga list.

## Pertanyaan ke support sebelum bayar

- Bisakah pod menarik image dari private registry (GHCR), dan bagaimana kredensialnya disimpan?
- Bagaimana secret env var disimpan, dan siapa yang bisa membacanya?
- Bisakah dua pod berkomunikasi lewat private network, dengan salah satunya tidak terbuka ke internet?
- Apakah "Bandwidth IIX" membatasi atau menagih trafik ke Singapore dan ke Google API?
- Apakah ukuran image dihitung dari storage volume?
- Apa yang terjadi pada pod dan volume saat saldo habis?
- Adakah API, CLI, atau webhook untuk mengganti image pod?

## Keputusan

Belum ada. Hasil trial dan keputusan GO atau NO-GO akan dicatat di `micropod-trial-results.md` di folder ini, sesuai PF-159 STEP 3 sampai STEP 10.

## Sumber

- [micropod.id](https://micropod.id/): homepage dan FAQ, dicek 2026-11-28
- [PF-159](../../plans/backlog/PF-159-micropod-hosting-gate-trial-todo.md): plan trial lengkap, termasuk kode probe dan skrip pemeriksa
- [PF-156](../../plans/in-progress/PF-156-deploy-bundle-a-auto-deploy-todo.md): jalur Cloud Run kalau hasilnya NO-GO
