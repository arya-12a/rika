// mcp-kirs — server MCP (Model Context Protocol) milik Kirs.
// Transport: Streamable HTTP di /mcp (port 8910) + stdio (--stdio).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import express from "express";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const PORT = process.env.PORT || 8910;

const text = (s) => ({ content: [{ type: "text", text: s }] });
const errText = (s) => ({ content: [{ type: "text", text: s }], isError: true });

// ---------- kalkulator aman (recursive descent, tanpa eval) ----------
function hitungEkspresi(src) {
  const s = String(src).replace(/\s+/g, "").replace(/,/g, ".");
  if (!/^[0-9+\-*/%^().]+$/.test(s)) throw new Error("Ekspresi hanya boleh berisi angka dan + - * / % ^ ( )");
  let i = 0;
  const peek = () => s[i];
  function parseExpr() {
    let v = parseTerm();
    while (peek() === "+" || peek() === "-") { const op = s[i++]; const r = parseTerm(); v = op === "+" ? v + r : v - r; }
    return v;
  }
  function parseTerm() {
    let v = parsePower();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = s[i++]; const r = parsePower();
      if ((op === "/" || op === "%") && r === 0) throw new Error("Tidak bisa dibagi nol");
      v = op === "*" ? v * r : op === "/" ? v / r : v % r;
    }
    return v;
  }
  function parsePower() {
    let v = parseUnary();
    if (peek() === "^") { i++; v = Math.pow(v, parsePower()); }
    return v;
  }
  function parseUnary() {
    if (peek() === "-") { i++; return -parseUnary(); }
    if (peek() === "+") { i++; return parseUnary(); }
    return parseAtom();
  }
  function parseAtom() {
    if (peek() === "(") { i++; const v = parseExpr(); if (peek() !== ")") throw new Error("Kurung tidak tertutup"); i++; return v; }
    const m = /^[0-9]*\.?[0-9]+/.exec(s.slice(i));
    if (!m) throw new Error(`Karakter tidak dikenal di posisi ${i}: "${s[i] ?? ""}"`);
    i += m[0].length;
    return parseFloat(m[0]);
  }
  const hasil = parseExpr();
  if (i !== s.length) throw new Error("Ekspresi tidak valid");
  if (!Number.isFinite(hasil)) throw new Error("Hasil tidak terdefinisi");
  return Math.round(hasil * 1e10) / 1e10;
}

// ---------- cuaca Open-Meteo ----------
const KODE_CUACA = {
  0: "Cerah", 1: "Cerah berawan tipis", 2: "Berawan sebagian", 3: "Mendung",
  45: "Berkabut", 48: "Berkabut tebal", 51: "Gerimis ringan", 53: "Gerimis", 55: "Gerimis lebat",
  61: "Hujan ringan", 63: "Hujan sedang", 65: "Hujan lebat", 66: "Hujan es ringan", 67: "Hujan es",
  71: "Salju ringan", 73: "Salju sedang", 75: "Salju lebat", 77: "Butiran salju",
  80: "Hujan lokal ringan", 81: "Hujan lokal sedang", 82: "Hujan lokal sangat lebat",
  85: "Salju lokal ringan", 86: "Salju lokal lebat",
  95: "Badai petir", 96: "Badai petir + hujan es ringan", 99: "Badai petir + hujan es lebat",
};

async function ambilCuaca(kota) {
  const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(kota)}&count=1&language=id&format=json`;
  const geo = await (await fetch(geoUrl)).json();
  const tempat = geo.results?.[0];
  if (!tempat) throw new Error(`Kota "${kota}" tidak ditemukan`);
  const fcUrl = `https://api.open-meteo.com/v1/forecast?latitude=${tempat.latitude}&longitude=${tempat.longitude}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto`;
  const fc = await (await fetch(fcUrl)).json();
  const c = fc.current;
  const nama = [tempat.name, tempat.admin1, tempat.country].filter(Boolean).join(", ");
  return [
    `Cuaca ${nama} (per ${c.time.replace("T", " ")} waktu setempat):`,
    `- Kondisi: ${KODE_CUACA[c.weather_code] ?? "Tidak diketahui"} (kode ${c.weather_code})`,
    `- Suhu: ${c.temperature_2m}°C (terasa seperti ${c.apparent_temperature}°C)`,
    `- Kelembapan: ${c.relative_humidity_2m}%`,
    `- Angin: ${c.wind_speed_10m} km/jam`,
  ].join("\n");
}

// ---------- Wikipedia Indonesia ----------
async function cariWikipedia(kataKunci) {
  const cariUrl = `https://id.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(kataKunci)}&srlimit=5&format=json&origin=*`;
  const cari = await (await fetch(cariUrl, { headers: { "User-Agent": "mcp-kirs/1.0" } })).json();
  const hasil = cari.query?.search ?? [];
  if (!hasil.length) throw new Error(`Tidak ada hasil Wikipedia untuk "${kataKunci}"`);
  const judulUtama = hasil[0].title;
  const ringkasUrl = `https://id.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(judulUtama.replace(/ /g, "_"))}`;
  const ringkas = await (await fetch(ringkasUrl, { headers: { "User-Agent": "mcp-kirs/1.0" } })).json();
  const lain = hasil.slice(1).map((h) => h.title);
  return [
    `**${ringkas.title ?? judulUtama}**`,
    ringkas.extract ?? "(ringkasan tidak tersedia)",
    ``,
    `Sumber: ${ringkas.content_urls?.desktop?.page ?? `https://id.wikipedia.org/wiki/${encodeURIComponent(judulUtama.replace(/ /g, "_"))}`}`,
    ...(lain.length ? [`Hasil terkait lain: ${lain.join(", ")}`] : []),
  ].join("\n");
}

// ---------- catatan ----------
const slugJudul = (judul) =>
  judul.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "tanpa-judul";

async function simpanCatatan(judul, isi) {
  await mkdir(DATA_DIR, { recursive: true });
  const file = path.join(DATA_DIR, slugJudul(judul) + ".json");
  const data = { judul, isi, disimpan: new Date().toISOString() };
  await writeFile(file, JSON.stringify(data, null, 2), "utf8");
  return `Catatan "${judul}" tersimpan (${isi.length} karakter).`;
}

async function bacaCatatan(judul) {
  const file = path.join(DATA_DIR, slugJudul(judul) + ".json");
  try {
    const data = JSON.parse(await readFile(file, "utf8"));
    return `# ${data.judul}\n(disimpan ${data.disimpan})\n\n${data.isi}`;
  } catch {
    throw new Error(`Catatan "${judul}" tidak ditemukan. Pakai daftar_catatan untuk melihat yang ada.`);
  }
}

async function daftarCatatan() {
  await mkdir(DATA_DIR, { recursive: true });
  const files = (await readdir(DATA_DIR)).filter((f) => f.endsWith(".json"));
  if (!files.length) return "Belum ada catatan tersimpan.";
  const baris = [];
  for (const f of files.sort()) {
    try {
      const d = JSON.parse(await readFile(path.join(DATA_DIR, f), "utf8"));
      baris.push(`- ${d.judul} (${d.isi.length} karakter, ${d.disimpan.slice(0, 10)})`);
    } catch { /* lewati file rusak */ }
  }
  return `Catatan tersimpan (${baris.length}):\n${baris.join("\n")}`;
}

// ---------- caption ----------
function buatCaption(topik, platform) {
  const t = topik.trim();
  const kata = t.toLowerCase().replace(/[^a-z0-9\s]/g, "").split(/\s+/).filter((w) => w.length > 2);
  const tagTopik = kata.slice(0, 3).map((w) => "#" + w).join(" ");
  const tagUmum = platform === "shorts"
    ? "#shorts #animasi #ceritaanimasi #fyp"
    : "#fyp #animasi #ceritaanimasi #animasiindonesia #viral";
  const pilihan = [
    `${t} 😳 Yang terakhir bikin kaget!\n${tagTopik} ${tagUmum}`,
    `Bayangkan kalau ${t.toLowerCase()} beneran terjadi... 🤯\n${tagTopik} ${tagUmum}`,
    `${t} — tonton sampai habis ya! 👀✨\n${tagTopik} ${tagUmum}`,
    `POV: ${t.toLowerCase()} 😱 Kalian tim mana?\n${tagTopik} ${tagUmum}`,
  ];
  return `Pilihan caption ${platform === "shorts" ? "YouTube Shorts" : "TikTok"} untuk "${t}":\n\n` +
    pilihan.map((p, i) => `${i + 1}. ${p}`).join("\n\n");
}

// ---------- definisi server + tools ----------
function buatServer() {
  const server = new McpServer({ name: "mcp-kirs", version: "1.0.0" });

  server.registerTool("waktu_sekarang", {
    title: "Waktu Sekarang",
    description: "Mengembalikan tanggal, hari, dan jam saat ini di zona Asia/Jakarta (WIB).",
    inputSchema: {},
  }, async () => {
    const now = new Date();
    const fmt = new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta", weekday: "long", day: "numeric", month: "long", year: "numeric",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
    });
    return text(`Sekarang: ${fmt.format(now)} WIB (Asia/Jakarta).`);
  });

  server.registerTool("hitung", {
    title: "Kalkulator",
    description: "Menghitung ekspresi matematika. Mendukung + - * / % ^ dan kurung, contoh: (12+8)*3^2.",
    inputSchema: { ekspresi: z.string().describe("Ekspresi matematika, mis. (12+8)*3") },
  }, async ({ ekspresi }) => {
    try { return text(`${ekspresi} = ${hitungEkspresi(ekspresi)}`); }
    catch (e) { return errText(`Gagal menghitung: ${e.message}`); }
  });

  server.registerTool("cuaca", {
    title: "Cuaca Kota",
    description: "Cuaca terkini sebuah kota (suhu, kondisi, kelembapan, angin) dari Open-Meteo.",
    inputSchema: { kota: z.string().describe("Nama kota, mis. Jakarta") },
  }, async ({ kota }) => {
    try { return text(await ambilCuaca(kota)); }
    catch (e) { return errText(`Gagal mengambil cuaca: ${e.message}`); }
  });

  server.registerTool("cari_wikipedia", {
    title: "Cari Wikipedia",
    description: "Mencari ringkasan artikel Wikipedia bahasa Indonesia berdasarkan kata kunci.",
    inputSchema: { kata_kunci: z.string().describe("Kata kunci pencarian, mis. Soekarno") },
  }, async ({ kata_kunci }) => {
    try { return text(await cariWikipedia(kata_kunci)); }
    catch (e) { return errText(`Gagal mencari Wikipedia: ${e.message}`); }
  });

  server.registerTool("simpan_catatan", {
    title: "Simpan Catatan",
    description: "Menyimpan catatan teks dengan judul. Judul sama akan menimpa catatan lama.",
    inputSchema: {
      judul: z.string().describe("Judul catatan"),
      isi: z.string().describe("Isi catatan"),
    },
  }, async ({ judul, isi }) => text(await simpanCatatan(judul, isi)));

  server.registerTool("baca_catatan", {
    title: "Baca Catatan",
    description: "Membaca catatan yang tersimpan berdasarkan judulnya.",
    inputSchema: { judul: z.string().describe("Judul catatan yang mau dibaca") },
  }, async ({ judul }) => {
    try { return text(await bacaCatatan(judul)); }
    catch (e) { return errText(e.message); }
  });

  server.registerTool("daftar_catatan", {
    title: "Daftar Catatan",
    description: "Menampilkan daftar semua judul catatan yang tersimpan.",
    inputSchema: {},
  }, async () => text(await daftarCatatan()));

  server.registerTool("hitung_kata", {
    title: "Hitung Kata",
    description: "Menghitung jumlah kata, karakter, dan kalimat dari sebuah teks.",
    inputSchema: { teks: z.string().describe("Teks yang mau dihitung") },
  }, async ({ teks }) => {
    const kata = teks.trim() ? teks.trim().split(/\s+/).length : 0;
    const kalimat = (teks.match(/[^.!?]+[.!?]+/g) || []).length || (teks.trim() ? 1 : 0);
    return text(`Kata: ${kata}\nKarakter: ${teks.length} (tanpa spasi: ${teks.replace(/\s/g, "").length})\nKalimat: ${kalimat}`);
  });

  server.registerTool("buat_caption", {
    title: "Buat Caption",
    description: "Membuat beberapa pilihan caption TikTok/YouTube Shorts + hashtag dari judul atau topik video.",
    inputSchema: {
      topik: z.string().describe("Judul/topik video, mis. Dunia Campuran manusia normal paling langka"),
      platform: z.enum(["tiktok", "shorts"]).optional().describe("Platform tujuan (default tiktok)"),
    },
  }, async ({ topik, platform }) => text(buatCaption(topik, platform ?? "tiktok")));

  return server;
}

const DAFTAR_TOOLS = [
  ["waktu_sekarang", "Tanggal, hari, jam sekarang (Asia/Jakarta)"],
  ["hitung", "Kalkulator ekspresi matematika"],
  ["cuaca", "Cuaca terkini kota (Open-Meteo)"],
  ["cari_wikipedia", "Ringkasan Wikipedia bahasa Indonesia"],
  ["simpan_catatan", "Simpan catatan teks berjudul"],
  ["baca_catatan", "Baca catatan berdasarkan judul"],
  ["daftar_catatan", "Daftar semua catatan tersimpan"],
  ["hitung_kata", "Hitung kata/karakter/kalimat"],
  ["buat_caption", "Pilihan caption TikTok/Shorts + hashtag"],
];

// ---------- mode stdio ----------
if (process.argv.includes("--stdio")) {
  const server = buatServer();
  await server.connect(new StdioServerTransport());
  console.error("mcp-kirs berjalan via stdio");
} else {
  // ---------- mode HTTP (Streamable HTTP, stateful session) ----------
  const app = express();
  app.use(express.json());

  // Auth sederhana: bila MCP_TOKEN diset, /mcp wajib header
  // "Authorization: Bearer <token>" atau query ?key=<token>.
  const MCP_TOKEN = process.env.MCP_TOKEN || "";
  const cekAuth = (req, res, next) => {
    if (!MCP_TOKEN) return next();
    const bearer = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (bearer === MCP_TOKEN || req.query.key === MCP_TOKEN) return next();
    res.status(401).json({ jsonrpc: "2.0", error: { code: -32001, message: "Unauthorized: token MCP salah/tidak ada" }, id: null });
  };
  app.use("/mcp", cekAuth);

  const transports = {}; // sessionId -> transport

  app.get("/", (_req, res) => {
    const rows = DAFTAR_TOOLS.map(([n, d]) => `<tr><td><code>${n}</code></td><td>${d}</td></tr>`).join("");
    res.type("html").send(`<!doctype html><html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>mcp-kirs</title>
<style>body{font-family:system-ui,sans-serif;max-width:720px;margin:2rem auto;padding:0 1rem;line-height:1.6}
code{background:#eee;padding:.1em .35em;border-radius:4px}pre{background:#111;color:#eee;padding:1rem;border-radius:8px;overflow:auto}
table{border-collapse:collapse}td{border-bottom:1px solid #ddd;padding:.35rem .8rem .35rem 0}</style></head><body>
<h1>mcp-kirs 🛠️</h1>
<p>Server MCP (Model Context Protocol) milik Kirs. Aplikasi AI lain bisa menyambung dan memakai tools di bawah ini.</p>
<h2>Tools</h2><table>${rows}</table>
<h2>Cara sambung</h2>
<p><b>Remote (Streamable HTTP):</b> arahkan aplikasi MCP ke URL <code>/mcp</code> di server ini, contoh <code>http://localhost:${PORT}/mcp</code>.</p>
<p><b>Lokal (stdio)</b>, contoh config untuk Claude Desktop / Cursor:</p>
<pre>{
  "mcpServers": {
    "mcp-kirs": {
      "command": "node",
      "args": ["/path/ke/mcp-server-kirs/server.mjs", "--stdio"]
    }
  }
}</pre>
</body></html>`);
  });

  app.post("/mcp", async (req, res) => {
    const sessionId = req.headers["mcp-session-id"];
    let transport;
    if (sessionId && transports[sessionId]) {
      transport = transports[sessionId];
    } else if (!sessionId && isInitializeRequest(req.body)) {
      transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (id) => { transports[id] = transport; },
      });
      transport.onclose = () => {
        if (transport.sessionId) delete transports[transport.sessionId];
      };
      const server = buatServer();
      await server.connect(transport);
    } else {
      res.status(400).json({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Bad Request: tidak ada session ID yang valid" },
        id: null,
      });
      return;
    }
    await transport.handleRequest(req, res, req.body);
  });

  const handleSessionRequest = async (req, res) => {
    const sessionId = req.headers["mcp-session-id"];
    if (!sessionId || !transports[sessionId]) {
      res.status(400).send("Session ID tidak valid atau tidak ada");
      return;
    }
    await transports[sessionId].handleRequest(req, res);
  };
  app.get("/mcp", handleSessionRequest);    // stream SSE server->client
  app.delete("/mcp", handleSessionRequest); // akhiri session

  app.listen(PORT, () => console.log(`mcp-kirs jalan di http://localhost:${PORT} (endpoint MCP: /mcp)`));
}
