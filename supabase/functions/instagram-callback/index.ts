import { oauthCallback } from "../_shared/hm-social.ts";
Deno.serve(req=>oauthCallback(req,"instagram"));
