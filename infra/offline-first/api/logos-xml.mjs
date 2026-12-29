// logos.xml from the local database, for the local workspace mode. Program
// selection and the XML are the ones the HMD renderer already uses in normal
// mode (selectLocalProgram, logosXml); only the data source changes.
import {selectLocalProgram} from "../../../src/lib/desktopLocalOnAir.ts";
import {logosXml, rotationTime} from "../../../supabase/functions/_shared/sponsorRotation.ts";
import {vmixImage} from "./vmix-xml.mjs";

export const LOGO_ROTATION_MS = 7000;

// Like the renderer, which only accepts a local PNG file: a logo must be in the station media store.
const localLogo = (value, available) => {
  const reference = vmixImage(value, available);
  return reference.startsWith("/v1/programs/media/") ? reference : "";
};

/** Same eligibility as eligibleLocalLogos in src/lib/desktopLogosXml.ts. */
export function eligibleLogos({programs = [], logos = [], available, timezone}, now = new Date()) {
  const program = selectLocalProgram(programs, now.getTime(), timezone);
  const today = rotationTime(now, timezone).today;
  const ready = program ? logos.filter(logo => logo.ativo && !logo.excluido && logo.programa_id === program.id &&
      logo.data_final && logo.data_final >= today && localLogo(logo.logo_url, available))
    .sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) || String(a.id).localeCompare(String(b.id))) : [];
  return {program, logos: ready};
}

/**
 * The renderer restarts the seven-second rotation when the selection changes;
 * a stateless server uses the clock slot instead, so every logo still gets
 * seven seconds in turn. An empty logo is the transparent blank PNG.
 */
export function renderLogosXml(state, now = new Date()) {
  const {program, logos} = eligibleLogos(state, now);
  const logo = logos.length ? logos[Math.floor(now.getTime() / LOGO_ROTATION_MS) % logos.length] : null;
  const scheduled = program ? {...program, estudio: program.estudio || null, dias_semana: program.dias_semana || null} : null;
  return logosXml(scheduled, logo, logo ? localLogo(logo.logo_url, state.available) : "", now);
}
