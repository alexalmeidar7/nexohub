import { createHash, sign, verify } from "node:crypto";
import { validCursor } from "./program-routes.mjs";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hour = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;
const days = new Set(["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"]);
const limit = 60000;

function program(row) {
  const data = row.data;
  if (!data || data.ativo !== true || data.deleted_at || typeof row.id !== "string" || !uuid.test(row.id) ||
      typeof data.nome !== "string" || !data.nome.trim() || data.nome.length > 160 ||
      typeof data.horario_inicio !== "string" || !hour.test(data.horario_inicio) ||
      typeof data.horario_fim !== "string" || !hour.test(data.horario_fim) ||
      !Array.isArray(data.dias_semana) || !data.dias_semana.length ||
      data.dias_semana.length > 7 || !data.dias_semana.every(day => days.has(day))) return null;
  const variableDate = data.variavel === true ? data.data_variavel : null;
  if (data.variavel === true && (typeof variableDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(variableDate))) return null;
  return {
    id: row.id, nome: data.nome, horario_inicio: data.horario_inicio, horario_fim: data.horario_fim,
    dias_semana: data.dias_semana, variavel: data.variavel === true, data_variavel: variableDate,
  };
}

export function publicSchedule(rows) {
  if (rows.length > 500) throw Error("schedule_capacity");
  const published = rows.filter(row => row.data?.ativo === true && !row.data.deleted_at).map(program);
  if (published.some(row => row === null)) throw Error("invalid_schedule");
  return published;
}

function canonical(envelope) {
  const { tenantId, epoch, cursor, issuedAt, programs } = envelope ?? {};
  if (typeof tenantId !== "string" || !uuid.test(tenantId) || !validCursor(epoch) || epoch === "0" || !validCursor(cursor) ||
      !Number.isSafeInteger(issuedAt) || issuedAt < 1 || !Array.isArray(programs) || programs.length > 500) {
    throw Error("invalid_schedule");
  }
  const normalized = programs.map(row => program({ id: row?.id, data: { ...row, ativo: true } }));
  if (normalized.some(row => row === null) || new Set(normalized.map(row => row.id)).size !== normalized.length) throw Error("invalid_schedule");
  const state = { tenantId, epoch, cursor, issuedAt, programs: normalized };
  const message = Buffer.from(JSON.stringify(["housemix-public-schedule-v1", state]));
  if (message.length > limit) throw Error("schedule_capacity");
  return { state, message };
}

export function signSchedule(envelope, key) {
  if (key.asymmetricKeyType !== "ed25519") throw Error("schedule_signature");
  const { state, message } = canonical(envelope);
  return { envelope: state, signature: sign(null, message, key).toString("base64url") };
}

export const scheduleMaxAge = 300000;
const digest = programs => createHash("sha256").update(JSON.stringify(programs)).digest("hex");
export function acceptSchedule(packet, { tenantId, epoch, key, previous, now = Date.now() }) {
  const { state, message } = canonical(packet?.envelope);
  if (state.tenantId !== tenantId || state.epoch !== epoch || key.asymmetricKeyType !== "ed25519" ||
      typeof packet.signature !== "string" || !/^[A-Za-z0-9_-]{86}$/.test(packet.signature) ||
      !verify(null, message, key, Buffer.from(packet.signature, "base64url"))) throw Error("schedule_signature");
  if (state.issuedAt > now + 5000 || now - state.issuedAt > scheduleMaxAge) throw Error("schedule_expired");
  if (previous && (BigInt(state.cursor) < BigInt(previous.cursor) || state.issuedAt < previous.issuedAt ||
      (state.cursor === previous.cursor && digest(state.programs) !== digest(previous.programs)))) throw Error("schedule_conflict");
  return state;
}
