import { isRadioId } from "./playerRadioChatScope";

export type PairBrand = { color: string; logo: string; name: string };
const known: Record<string, {owner: string; logo: string; name: string; color: string}> = {
  positivafm: {owner:"452ebd1e-61a0-42dd-bf80-231a3f426c83",logo:"/logos/positiva.png",name:"Positiva FM 99.1",color:"#f20d0f"},
  interativafm: {owner:"9cab6c46-c32a-4c19-94db-773dcfaf7632",logo:"/logos/interativa.svg",name:"Interativa FM 94.9",color:"#242428"},
};
const clean = (v: unknown) => typeof v === "string" ? v.trim() : "";
const validLogo = (v: string) => /^(https?:\/\/|\/(?!\/)|data:image\/)/i.test(v);
function colorValue(v: unknown): string {
  const c=clean(v).replace(/^#/,"");
  if (/^[0-9a-f]{6}$/i.test(c)) return "#"+c;
  if (/^[0-9a-f]{3}$/i.test(c)) return "#"+c.split("").map(x=>x+x).join("");
  return "";
}
export function readPairBrand(data: any, slug: string): PairBrand | null {
  if (!data || data.error || !isRadioId(data.userId)) return null;
  const owner=data.userId.toLowerCase();
  const preset=known[slug];
  if (preset && owner!==preset.owner) return null;
  if (data.empresa?.user_id && clean(data.empresa.user_id).toLowerCase()!==owner) return null;
  const name=clean(data.empresa?.nome)||preset?.name||"";
  const logo=[data.empresa?.logo,data.empresa?.logo_url,preset?.logo].map(clean).find(validLogo)||"";
  const color=colorValue(data.playerColors?.dominantColor)||colorValue(data.playerColors?.homeAccent)||preset?.color||"#242428";
  return name ? {name,logo,color} : null;
}
export function pairFallbackLogo(slug: string, owner: string): string {
  const preset=known[slug];
  return preset && preset.owner===owner.toLowerCase() ? preset.logo : "";
}
