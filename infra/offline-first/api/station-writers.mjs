// The House Mix principal and its secondaries (S1, S2…) use the same screens over the principal's database:
// both may write. Only the station's own services (song capture, scheduled vMix, backups) stay on the principal.
const stationComputers = new Set(["primary_server", "workstation"]);
export const stationComputer = device => stationComputers.has(device?.device_role);
/** Owner, administrator or a team access (Locutor, Comercial…): what a team access changes is limited by its functions
 *  before any of these routes (team-access.mjs). */
export const stationEditor = account => ["owner", "admin"].includes(account?.role) || account?.role === "operator" && String(account.user_subject ?? "").startsWith("equipe:");
