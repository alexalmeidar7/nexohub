/** The public page never talks to the old cloud: these two questions are answered with what the page already loaded. */
type Row = Record<string, unknown>;
let content: { patrocinadores?: Row[]; anuncios?: Row[]; programas?: Row[]; live?: string } = {};
export const setContent = (value: typeof content) => { content = value; };
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
export const supabase = { functions: { invoke: async (name: string) => {
  const query = new URLSearchParams(name.split("?")[1] ?? "");
  if (query.get("section") === "linkbio_sponsors") return { error: null, data: { logos: (content.patrocinadores ?? [])
    .filter(row => row.programa_id === query.get("program_id") && (!row.data_final || String(row.data_final).slice(0, 10) >= today())) } };
  if (query.get("section") === "linkbio_ad") {
    const ads = (content.anuncios ?? []).filter(ad => String(ad.start_date).slice(0, 10) <= today() && String(ad.end_date).slice(0, 10) >= today() &&
      (!(ad.program_ids as string[] | null)?.length || (ad.program_ids as string[]).includes(content.live ?? "")));
    const others = ads.length > 1 ? ads.filter(ad => ad.id !== query.get("previous")) : ads, ad = others[Math.floor(Math.random() * others.length)];
    return { error: null, data: { ad: ad ? { id: ad.id, image_url: ad.image_url, link_url: ad.link_url, visit: "" } : null } };
  }
  return { error: null, data: null };
} } };
