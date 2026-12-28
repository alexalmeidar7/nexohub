// Shared screens import both clients even before an operator signs in.
export function isLocalDesktop(location: Pick<Location, "protocol" | "hostname" | "search">) {
  return location.protocol === "housemix:" && location.hostname === "desktop" &&
    ["local-workspace", "programs-homologation", "music-homologation"]
      .includes(new URLSearchParams(location.search).get("app") ?? "");
}

export const localDesktop = import.meta.env.MODE === "offline-pilot" ||
  (typeof window !== "undefined" && ((window as { __houseMixOnline?: boolean }).__houseMixOnline === true || isLocalDesktop(window.location) ||
    window.location.protocol==="https:" && /^\/housemix-votar\/[a-z0-9][a-z0-9-]{1,62}$/.test(window.location.pathname)));
export const rejectCloudRequest = async (): Promise<Response> => {
  throw new Error("cloud_unavailable_in_local_hmo");
};
