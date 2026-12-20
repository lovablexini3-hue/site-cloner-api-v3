import express from "express";
import { spawn } from "child_process";
import { randomUUID } from "crypto";
import fs from "fs";
import path from "path";
import dns from "dns/promises";
import net from "net";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: "10kb" }));

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.API_KEY;
const DATA_DIR = process.env.DATA_DIR || "/tmp/jobs";
const MAX_PAGES = process.env.MAX_PAGES || "200";
const jobs = new Map();

fs.mkdirSync(DATA_DIR, { recursive: true });

// Página de prueba servida en la misma URL que la API (sin clave: solo el HTML)
app.use(express.static(path.join(__dirname, "public")));

// CORS: permite llamar la API desde otras webs (Lovable, etc.)
app.use((req, res, next) => {
  res.set({
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, x-api-key",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Expose-Headers": "Content-Disposition",
  });
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

// Autenticación por cabecera x-api-key
app.use((req, res, next) => {
  if (!API_KEY) return next();
  if (req.headers["x-api-key"] !== API_KEY) {
    return res.status(401).json({ error: "API key inválida" });
  }
  next();
});

function isPrivateIp(ip) {
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    return l === "::1" || l.startsWith("fc") || l.startsWith("fd") || l.startsWith("fe80");
  }
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

// Evita que la API consulte tu red interna de Railway (SSRF) en la URL inicial
async function validateUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("URL no válida");
  }
  if (!["http:", "https:"].includes(u.protocol)) throw new Error("Solo http o https");
  const addrs = await dns.lookup(u.hostname, { all: true });
  if (addrs.some((a) => isPrivateIp(a.address))) throw new Error("Dominio no permitido");
  return u;
}

// Ejecuta un comando y devuelve código y salida (no falla por código distinto de 0)
function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, opts);
    let out = "";
    p.stdout?.on("data", (d) => (out += d));
    p.stderr?.on("data", (d) => (out += d));
    p.on("error", reject);
    p.on("close", (code) => resolve({ code, out }));
  });
}

function countFiles(dir) {
  let n = 0;
  const walk = (d) => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      f.isDirectory() ? walk(p) : n++;
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return n;
}

// POST /clone  { "url": "https://ejemplo.com" }  -> { id }
app.post("/clone", async (req, res) => {
  let u;
  try {
    u = await validateUrl(req.body?.url);
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }

  const id = randomUUID();
  const dir = path.join(DATA_DIR, id);
  const outDir = path.join(dir, "out");
  fs.mkdirSync(dir, { recursive: true });

  const job = {
    id,
    url: u.href,
    status: "running",
    files: 0,
    log: "",
    zip: null,
    error: null,
  };
  jobs.set(id, job);
  res.status(202).json({ id, status: "running" });

  // Se ejecuta en segundo plano con perfectclone (repo eshaangulati123/rea-website)
  (async () => {
    try {
      const r = await run("perfectclone", ["clone", u.href, "-o", outDir, "--max-pages", MAX_PAGES]);
      job.log = r.out.slice(-20000);

      const siteDir = path.join(outDir, "site");
      job.files = countFiles(siteDir);
      if (job.files === 0) throw new Error("perfectclone no descargó ningún archivo");

      const name = u.hostname.replace(/^www\./, "");
      const zipPath = path.join(dir, `${name}.zip`);
      const z = await run("zip", ["-r", "-q", zipPath, "."], { cwd: siteDir });
      if (z.code !== 0) throw new Error("Fallo al crear el ZIP");

      job.zip = zipPath;
      job.status = "done";
    } catch (e) {
      job.status = "error";
      job.error = e.message;
    }
  })();
});

// GET /jobs/:id  -> estado
app.get("/jobs/:id", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: "No existe" });
  res.json({
    id: job.id,
    url: job.url,
    status: job.status,
    files: job.files,
    error: job.error,
  });
});

// GET /jobs/:id/zip  -> descarga el ZIP
app.get("/jobs/:id/zip", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job || job.status !== "done") {
    return res.status(404).json({ error: "ZIP no disponible" });
  }
  res.download(job.zip, path.basename(job.zip));
});

app.listen(PORT, () => console.log(`Escuchando en ${PORT}`));
