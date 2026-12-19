import { useState, useEffect } from "react";
import { desktopStationSlug } from "@/lib/desktopStationSlug";
import { localXmlSlug } from "@/lib/desktopLocalOnAir";
import { supabase } from "@/integrations/supabase/client";
import { findClientAccountById, findClientAccountByEmail } from "@/lib/clientAuthAccounts";

export function useUserSlug(userId?: string) {
  const [resolved, setResolved] = useState<{owner:string; slug:string} | null>(null);
  const account = userId && (findClientAccountById(userId) || findClientAccountByEmail(userId));

  useEffect(() => {
    if (!userId) return;
    const acc = findClientAccountById(userId) || findClientAccountByEmail(userId);
    if (acc?.slug) {
      // Accounts resolved from the session carry their slug; on the desktop it is passed through
      // desktopStationSlug again so the station's XML mirror folder stays registered, as before.
      if (window.houseMixDesktop) void desktopStationSlug(acc.parentUserId || acc.id, acc.slug).catch(() => {});
      return;
    }
    let active = true;
    const resolvedId = acc?.parentUserId || acc?.id || userId;
    (async () => {
      // O slug no nexohub é derivado do nome da rádio na empresa_config quando não há um campo explícito,
      // mas o App.tsx usa :userSlug vindo da URL. Para fins de linkagem de endpoints,
      // vamos buscar o nome da empresa e gerar um slug compatível.
      const cached = window.houseMixDesktop && localXmlSlug(resolvedId);
      if (cached && /^[a-z0-9_-]{1,64}$/i.test(cached) && cached !== resolvedId.slice(0,8)) {
        const slug = await desktopStationSlug(resolvedId, cached);
        if (active) setResolved({owner:userId, slug});
        return;
      }
      const { data, error } = await supabase
        .from("empresa_config")
        .select("nome")
        .eq("user_id", resolvedId)
        .maybeSingle();
      
      if (window.houseMixDesktop && (error || !data?.nome)) return;
      const setSlug = (slug:string) => { if(active) setResolved({owner:userId, slug}); };
      if (data?.nome && window.houseMixDesktop) {
        setSlug(await desktopStationSlug(resolvedId, data.nome));
      } else if (data?.nome) {
        const cleanSlug = data.nome
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9]+/g, "")
          .slice(0, 32);
        setSlug(cleanSlug);
      } else {
        setSlug(resolvedId.slice(0, 8));
      }
    })();
    return () => { active = false; };
  }, [userId]);

  return (account && account.slug) || (resolved && resolved.owner === userId ? resolved.slug : null);
}


