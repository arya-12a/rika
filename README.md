# mcp-kirs 🛠️

Server **MCP (Model Context Protocol)** milik Kirs. Aplikasi AI lain (Claude Desktop, Cursor, aplikasi chat yang mendukung MCP, dll.) bisa menyambung ke server ini dan memakai tools-nya.

## Tools

| Tool | Fungsi |
|---|---|
| `waktu_sekarang` | Tanggal, hari, dan jam sekarang (Asia/Jakarta) |
| `hitung` | Kalkulator ekspresi matematika (`+ - * / % ^` dan kurung) |
| `cuaca` | Cuaca terkini kota — suhu, kondisi, kelembapan, angin (Open-Meteo, tanpa API key) |
| `cari_wikipedia` | Ringkasan artikel Wikipedia bahasa Indonesia |
| `simpan_catatan` | Simpan catatan teks berjudul (folder `data/`) |
| `baca_catatan` | Baca catatan berdasarkan judul |
| `daftar_catatan` | Daftar semua catatan tersimpan |
| `hitung_kata` | Hitung kata, karakter, dan kalimat dari teks |
| `buat_caption` | Pilihan caption TikTok/YouTube Shorts + hashtag dari topik video |

## Cara menjalankan lokal

Butuh Node.js 18+ (disarankan 20/22/24).

```bash
npm install
npm start            # mode HTTP, port 8910
```

Buka `http://localhost:8910/` untuk halaman info, endpoint MCP-nya di `http://localhost:8910/mcp`.
Port bisa diganti lewat environment variable `PORT`.

Mode stdio (untuk aplikasi desktop):

```bash
node server.mjs --stdio
```

## Cara menyambungkan aplikasi lain

### 1. Lokal (stdio) — Claude Desktop / Cursor

Tambahkan ke file config MCP aplikasi tersebut (sesuaikan path-nya):

```json
{
  "mcpServers": {
    "mcp-kirs": {
      "command": "node",
      "args": ["/path/ke/mcp-server-kirs/server.mjs", "--stdio"]
    }
  }
}
```

### 2. Remote (Streamable HTTP)

Kalau server sudah jalan dan bisa diakses lewat internet, aplikasi yang mendukung MCP remote cukup diarahkan ke URL endpoint-nya:

```
https://alamat-server-kamu/mcp
```

Di aplikasi yang memakai config JSON, bentuknya kira-kira:

```json
{
  "mcpServers": {
    "mcp-kirs": {
      "url": "https://alamat-server-kamu/mcp"
    }
  }
}
```

## Deploy permanen gratis

Server ini aplikasi Node biasa, jadi bisa dideploy di layanan gratis seperti:

- **Render** (render.com): buat *Web Service* dari repo GitHub, build command `npm install`, start command `npm start`. Render memberi URL `https://nama-app.onrender.com`, endpoint MCP-nya `https://nama-app.onrender.com/mcp`. Catatan: paket gratis bisa "tidur" saat tidak dipakai, request pertama jadi lambat.
- **Railway** (railway.app): *New Project → Deploy from GitHub*, start command `npm start`, lalu aktifkan domain publik di Settings → Networking.
- **VPS sendiri**: clone proyek, `npm install`, jalankan `PORT=8910 npm start` di belakang reverse proxy (nginx/Caddy) dengan HTTPS. Pakai `pm2` atau systemd supaya tetap jalan.

Penting: catatan (`simpan_catatan`) disimpan di folder `data/` di server. Di Render/Railway paket gratis, filesystem bisa ter-reset saat deploy ulang — catatan lama bisa hilang. Untuk catatan permanen, pakai VPS atau tambahkan database.

## Catatan

- Tidak ada API key yang dibutuhkan: cuaca dari Open-Meteo, Wikipedia dari API publik.
- Server belum punya autentikasi — siapa pun yang tahu URL-nya bisa memakai tools-nya (termasuk membaca/menulis catatan). Jangan sebar URL publiknya sembarangan, atau tambahkan token sebelum dipakai serius.
