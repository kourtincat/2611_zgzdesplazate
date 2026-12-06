// Buzón de sugerencias anónimo: sólo se guarda el texto, la pantalla desde la que se envía y el día.
// Ni IP, ni identificador, ni hora exacta. data/feedback.ndjson (no se publica).
// Leerlo: GET /api/feedback con cabecera "Authorization: Bearer <FEEDBACK_TOKEN>" (variable de entorno),
// la página privada /buzon (contraseña; ver BUZON_HASH) o directamente el fichero en el servidor.
import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";

const FILE = path.resolve(process.cwd(), "data", "feedback.ndjson");
const recent = new Map(); // dispositivo -> último envío (en memoria, sólo para frenar spam)
const err = (code, msg) => Object.assign(new Error(msg), { code });

export function addFeedback(b) {
  const text = String(b.text || "").replace(/\s+/g, " ").trim().slice(0, 1500);
  if (text.length < 3) throw err(400, "Escribe algo más");
  const client = String(b.client || "").slice(0, 64), now = Date.now();
  if (client && now - (recent.get(client) || 0) < 60000) throw err(429, "Espera un minuto antes de enviar otra");
  if (client) recent.set(client, now);
  const kind = ["idea", "error", "otro"].includes(b.kind) ? b.kind : "otro";
  const rec = { day: new Date().toISOString().slice(0, 10), kind, view: String(b.view || "").slice(0, 20), text };
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.appendFileSync(FILE, JSON.stringify(rec) + "\n");
  return { ok: true };
}

// Acceso: el token de siempre (FEEDBACK_TOKEN) o la contraseña de la página /buzon, de la que el servidor sólo
// guarda un hash scrypt en BUZON_HASH («sal:hash», en hex). Comparación en tiempo constante.
function passOk(pass) {
  const [salt, hash] = String(process.env.BUZON_HASH || "").split(":");
  if (!salt || !hash || !pass) return false;
  const want = Buffer.from(hash, "hex"), got = crypto.scryptSync(pass, Buffer.from(salt, "hex"), want.length);
  return crypto.timingSafeEqual(want, got);
}
export function listFeedback(auth) {
  const token = process.env.FEEDBACK_TOKEN, given = String(auth || "").replace(/^Bearer /, "");
  if (!((token && given === token) || passOk(given))) throw err(401, "Contraseña incorrecta");
  try { return fs.readFileSync(FILE, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
}
