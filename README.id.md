# demo-video

Skill Claude Code untuk membuat **video demo dan tutorial bernarasi dari aplikasi web**. Skill ini menentukan apa yang perlu ditunjukkan (dari commit, changelog, role, atau fitur), menulis storyboard lalu menunggu persetujuan Anda, menyiapkan data uji, merekam aplikasi dengan Playwright (Chrome sistem, kamera sinematik, caption, sorotan elemen), membuat narasi per kalimat, memeriksa bahwa audio benar-benar mengucapkan skrip, mengoreksi selisih audio dan gambar, membungkus hasil dengan intro/outro Remotion bila diminta, lalu menyerahkan mp4 H.264 beserta pemeriksaan contact sheet.

Versi 0.1. Penulis: Jonathan Albertus Widjaja. Lisensi MIT.

> **Status platform.** Hanya macOS (Apple silicon) yang dikembangkan dan diverifikasi. Linux dan Windows **belum diuji**; lihat [Dukungan platform](#dukungan-platform).

## Isinya

- **Alur storyboard dulu** dengan aturan keras: persetujuan sebelum merekam, tanpa data produksi, tanpa klaim yang tidak diperagakan di video.
- **Harness rekaman** (`scripts/lib.mjs`): login lewat API, form, atau tanpa login; penutupan popup otomatis; caption; kursor terlihat; zoom sinematik dengan cincin sorot dan kartu bab; waktu tunggu dipotong dari video akhir; segmen HP; kartu judul dengan warna merek Anda.
- **Narasi per kalimat**, di-cache berdasarkan hash teks, dengan mesin yang bisa diganti: `say` macOS, ElevenLabs (lewat konektor atau file yang dibuat lebih dulu, lengkap dengan penanganan rate limit), dan OmniVoice lokal dengan suara acuan milik Anda.
- **Gerbang audio Whisper**: mentranskrip narasi dan video akhir lalu membandingkannya dengan skrip. Agen tidak bisa mendengar, tetapi bisa membaca.
- **Sinkron audio dan gambar**: rekaman Playwright berjalan sekitar 10 persen lebih lambat dari jam dinding. Penanda waktu di setiap frame memungkinkan `retime.py` menyamakan video dengan waktu nyata.
- **Remotion** opsional untuk intro/outro dengan properti merek.
- **Aplikasi demo** kecil (`demo-app/`) supaya semuanya bisa dicoba tanpa aplikasi sendiri.

## Kebutuhan

| Kebutuhan | Untuk | Pasang (macOS) |
|---|---|---|
| Node.js 18+ | semuanya | `brew install node` |
| Google Chrome | merekam (Playwright `channel: 'chrome'`) | `brew install --cask google-chrome` |
| ffmpeg + ffprobe dengan libx264 dan aac | merekam, render | `brew install ffmpeg` |
| Python 3 dengan numpy | koreksi waktu audio/gambar | `python3 -m venv ~/.demo-video/venv && ~/.demo-video/venv/bin/pip install numpy` |
| faster-whisper (opsional) | gerbang audio | `~/.demo-video/venv/bin/pip install faster-whisper` |
| `say` macOS (bawaan) atau layanan TTS | narasi | bawaan di macOS |
| OmniVoice / VoiceStudio (opsional) | kloning suara lokal | lihat `skills/demo-video/references/narration.md` |
| Remotion (opsional) | intro/outro | dipasang oleh `wrap.sh` saat pertama dipakai; lihat catatan lisensi |

`node skills/demo-video/scripts/doctor.mjs` memeriksa semuanya dan mencetak perintah pemasangan untuk yang belum ada.

## Pemasangan

Sebagai plugin Claude Code:

```
/plugin marketplace add nathanwidjaja10/demo-video-skill
/plugin install demo-video@demo-video-skill
```

Atau manual:

```bash
git clone https://github.com/nathanwidjaja10/demo-video-skill
ln -s "$PWD/demo-video-skill/skills/demo-video" ~/.claude/skills/demo-video
cd demo-video-skill/skills/demo-video/scripts && npm i
node doctor.mjs
node link-ffmpeg.mjs
```

Lalu minta Claude, misalnya "buat video demo perubahan sejak commit abc123" atau "rekam tutorial untuk role admin". Skill akan berhenti di storyboard untuk menunggu persetujuan Anda.

## Mulai cepat 5 menit (tanpa API key, tanpa internet)

```bash
git clone https://github.com/nathanwidjaja10/demo-video-skill && cd demo-video-skill
(cd skills/demo-video/scripts && npm i && node doctor.mjs && node link-ffmpeg.mjs)

python3 -m http.server 8071 --directory demo-app &          # aplikasi demo "Taskboard"
export DEMO_CONFIG=$PWD/demo-app/demo.config.json            # URL dasar, penutup popup, merek
node skills/demo-video/examples/01-quick-tour.mjs            # merekam dan merender demo-out/quick-tour.mp4 (sekitar semenit)
skills/demo-video/scripts/check-video.sh demo-out/quick-tour.mp4   # durasi, codec, loudness, contact sheet
```

Anda akan mendengar `say` macOS membaca empat kalimat sementara kursor membuat sebuah tugas di aplikasi demo. `02-cinematic-tour.mjs` menambahkan kamera zoom, label, dan waktu tunggu yang dipotong; `03-desktop-and-phone.mjs` menggabungkan segmen desktop dan segmen berukuran HP.

## Konfigurasi

Salin `skills/demo-video/templates/demo.config.example.json` menjadi `demo.config.json` di proyek Anda (atau set `DEMO_CONFIG`).

```jsonc
{
  "baseUrl": "http://localhost:8080",
  "login": { "type": "api", "endpoint": "/api/auth/login", "body": { "email": "$DEMO_USER", "password": "$DEMO_PASS" } },
  "dismissOnSight": [{ "when": "text=Welcome", "click": "button:has-text('Skip')" }],
  "hideSelectors": ["nextjs-portal"],
  "preseedStorage": { "local": { "onboarding_done": "true" } },
  "brand": { "name": "Acme", "accent": "#f59e0b", "background": ["#4f46e5", "#2b2f9e", "#0e1424"] },
  "narration": { "engine": "say", "voice": "Samantha" }
}
```

Kredensial tidak pernah disimpan di file: ekspor `DEMO_USER` dan `DEMO_PASS`. Setiap kunci dijelaskan di `skills/demo-video/references/recording.md` (berbahasa Inggris).

## Mesin narasi

| Mesin (`NARRATOR=`) | Berjalan di | Biaya | Persiapan | Status |
|---|---|---|---|---|
| `say` (bawaan) | bawaan macOS | gratis | tidak ada | Terverifikasi di macOS |
| `elevenlabs` | layanan ElevenLabs; audio dibuat lebih dulu lewat konektor atau API, disimpan dengan `scripts/tts.mjs` | kredit | akun ElevenLabs | Alat cache, pemotongan chunk, dan pemecahan tersedia; sisi layanan tidak diuji pada verifikasi |
| `omnivoice` | model lokal lewat toolkit VoiceStudio | gratis, lambat | beberapa GB, venv Python, suara acuan yang **boleh Anda kloning** | Diadaptasi dari pipeline yang pernah berjalan; tidak dijalankan pada verifikasi |

## Dukungan platform

| Platform | Status |
|---|---|
| macOS (Apple silicon) | Dikembangkan dan diverifikasi dari ujung ke ujung: doctor, rekaman, koreksi waktu, narasi `say`, render mp4, contact sheet |
| macOS (Intel) | Diperkirakan berjalan, belum diuji |
| Linux | Belum diuji. Tidak ada `say` (pakai audio yang dibuat lebih dulu); Chrome harus Google Chrome asli di `/opt/google/chrome/chrome` |
| Windows | Belum diuji. `ffmpeg-hq.sh` adalah skrip bash (pakai WSL); `link-ffmpeg.mjs` menolak berjalan native |

Laporan dan patch untuk Linux dan Windows disambut.

## Tips sumber daya

- Rekam take akhir **sendirian**: model suara, render Remotion, atau browser lain yang berjalan bersamaan membuat caption terlambat dan potongan jatuh di frame yang salah.
- Take 1080p berdurasi 3 menit memerlukan beberapa GB disk saat render; hapus berkas antara `.webm` dan `.wall.mp4` sesudahnya.
- Generate suara lokal lambat di laptop (puluhan detik per kalimat). Mulai segera setelah narasi disetujui. Jalankan satu generator pada satu waktu.
- Remotion merender sekitar 10 frame per detik pada 1080p; jalankan di background.
- Satu panggilan tool agen sering dipotong sekitar dua menit: jalankan rekaman panjang di background lalu cek berkala.

## Catatan lisensi

- Repositori ini: MIT (`LICENSE`). Tidak menyertakan kode, model, atau suara pihak ketiga; lihat `NOTICE.md`.
- **Remotion bukan MIT.** Gratis untuk individu dan tim kecil, di atas itu perlu lisensi perusahaan (https://www.remotion.pro/license). Skill akan bertanya dulu sebelum memakainya, dan bawaannya tanpa pembungkus.
- **Kloning suara memerlukan izin.** Hanya kloning suara Anda sendiri atau suara yang pemiliknya setuju. Jangan kloning suara dari pustaka suara atau tokoh publik.
- ElevenLabs, Chrome, ffmpeg, dan bobot model memiliki ketentuan masing-masing.

## Struktur repositori

```
skills/demo-video/SKILL.md        ringkasan, aturan keras, alur kerja (sengaja singkat)
skills/demo-video/references/     rekaman, narasi, gerbang audio, storyboard, remotion, jebakan umum
skills/demo-video/scripts/        lib.mjs, doctor, adapter narasi, retime, gerbang Whisper, proyek Remotion
skills/demo-video/templates/      templat storyboard dan konfigurasi
skills/demo-video/examples/       tiga skrip rekaman yang bisa dijalankan
demo-app/                         aplikasi statis kecil untuk berlatih
.claude-plugin/                   manifest plugin dan marketplace
```

Versi Inggris: [README.md](README.md).
