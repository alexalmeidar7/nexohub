import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { CLIENT_ACCOUNTS } from "@/lib/clientAuthAccounts";
import { desktopStationSlug } from "@/lib/desktopStationSlug";
import {
  readCachedStationAccounts, resolveStationAccounts, setSessionStationAccounts,
  subscribeSessionStationAccounts, writeCachedStationAccounts, type StationAccountSources,
} from "@/lib/sessionStationAccount";

const supabaseSources: StationAccountSources = {
  async subUser(userId) {
    const { data, error } = await supabase.from("sub_users")
      .select("parent_user_id, ativo, allowed_modules").eq("auth_user_id", userId).maybeSingle();
    if (error) throw error;
    return data;
  },
  async stationName(ownerId) {
    const { data, error } = await supabase.from("empresa_config").select("nome").eq("user_id", ownerId).maybeSingle();
    if (error) throw error;
    return data?.nome ?? null;
  },
  slug: (ownerId, name) => desktopStationSlug(ownerId, name),
};

function inCatalogue(user: User) {
  const id = user.id.toLowerCase(), email = (user.email || "").trim().toLowerCase();
  return CLIENT_ACCOUNTS.some(c => c.id.toLowerCase() === id || (!!email && (c.email.toLowerCase() === email ||
    !!c.aliases?.some(a => a.toLowerCase() === email))));
}

/**
 * HMD only: identifies the station of an account missing from the embedded
 * catalogue (official builds ship it empty). Two reads per sign-in, none for
 * catalogue accounts or in the web app. The last good result is kept locally,
 * per account, for offline starts and when the reads fail.
 */
export function useSessionStationAccount(user: User | null, sources: StationAccountSources = supabaseSources) {
  const [version, setVersion] = useState(0);
  useEffect(() => subscribeSessionStationAccounts(() => setVersion(v => v + 1)), []);
  const userId = user?.id;
  useEffect(() => {
    const desktop = typeof window !== "undefined" && !!window.houseMixDesktop;
    if (!user || !desktop || inCatalogue(user)) {
      setSessionStationAccounts([]);
      return;
    }
    const cached = readCachedStationAccounts(user.id);
    setSessionStationAccounts(cached ?? []);
    let active = true;
    resolveStationAccounts(user, sources).then(records => {
      if (!active || !records) return;
      setSessionStationAccounts(records);
      writeCachedStationAccounts(user.id, records);
    }).catch(() => { /* keep the cached identity */ });
    return () => { active = false; };
    // Resolve once per account; email changes come with a new session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, sources]);
  return version;
}
