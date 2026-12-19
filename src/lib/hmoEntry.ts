export const legacyHmoPages = {
  programas: "programs",
  apresentadores: "presenters",
  clientes: "clients",
  agenda: "agenda",
  blitz: "blitz",
  tp: "teleprompters",
  enquete: "poll",
  batalha: "battle",
  quiz: "quiz",
  logos: "logos",
  broadcast: "broadcast",
  configtelapromo: "promo-screen",
  noticias: "scripts",
  musica: "music",
  promocoes: "promotions",
  testemunhais: "citations",
} as const;

export type LocalHmoTab = typeof legacyHmoPages[keyof typeof legacyHmoPages] |
  "campaigns" | "interactivity" | "locutor" | "studio-web" | "studio-images";

type LocalHmoEntry = {tab:LocalHmoTab;onlineHref?:string;tpView?:"menu"|"tp"|"controlar";scene?:{slug:string;id:string;slot:number}};
const studioPath=/^\/cenario-estudio-web\/([a-z0-9][a-z0-9-]{0,62})\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/i;

export function resolveHmoEntry(location: Pick<Location, "protocol" | "pathname" | "search">, enabled: boolean): LocalHmoEntry|null {
  if (!enabled || location.protocol !== "https:") return null;
  const query = new URLSearchParams(location.search);
  if(location.pathname==="/tp-externo"&&query.get("hmo")==="local"){
    const view=query.get("view");
    return {tab:"teleprompters",tpView:view==="tp"||view==="controlar"?view:"menu"};
  }
  if (location.pathname === "/housemix-local") return { tab: "promotions" as const };
  const studio=studioPath.exec(location.pathname);
  if(studio&&query.get("hmo")==="local"){
    const slot=Number(query.get("slot")??0);
    return {tab:"studio-web",scene:{slug:studio[1].toLowerCase(),id:studio[2].toLowerCase(),
      slot:Number.isInteger(slot)&&slot>=1&&slot<=12?slot:0}};
  }
  if (location.pathname !== "/" || query.get("hmo") === "online") return null;
  const page = query.get("page");
  if(page==="cenario"&&query.get("studio")==="imagens")return {tab:"studio-images",onlineHref:"/?page=cenario&hmo=online"};
  if (page === "cenario" && query.get("studio") === "web") return {
    tab: "studio-web" as const, onlineHref: "/?page=cenario&hmo=online",
  };
  if (!page || !Object.prototype.hasOwnProperty.call(legacyHmoPages, page)) return null;
  return { tab: legacyHmoPages[page as keyof typeof legacyHmoPages], onlineHref: "/?" + new URLSearchParams({page, hmo:"online"}) };
}
