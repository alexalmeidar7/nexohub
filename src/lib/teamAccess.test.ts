import { expect, it } from "vitest";
import { accessMessage, formatTeamKey, isTeamEmail, teamJoinMessage, teamPages, teamSummary, type TeamCard } from "./teamAccess";
it("formats the key, recognizes team e-mails and never copies the password", () => {
  expect(formatTeamKey(" k7m4 p2x9zz")).toBe("K7M4-P2X9"); expect(formatTeamKey("k7m")).toBe("K7M");
  expect(isTeamEmail("Locutor.interativafm@housemix.net")).toBe(true); expect(isTeamEmail("contato@interativafm.net")).toBe(false);
  expect(teamSummary(["logos", "shopping"])).toBe("Logos"); expect(teamSummary(["programas", "noticias", "agenda", "broadcast", "cenario", "enquete", "batalha"])).toMatch(/ e mais 2$/);
  expect(teamPages(["atendimento", "logos"]).has("chatbot")).toBe(true);
  expect(accessMessage({ profile: "opec", email: "opec.x@housemix.net", key: "AAAA-BBBB", modules: [], computers: [] } as TeamCard)).toContain("a mesma da rádio");
  expect(teamJoinMessage(new Error("Error invoking remote method: Error: team_refused"))).toMatch(/não conferem/);
});
