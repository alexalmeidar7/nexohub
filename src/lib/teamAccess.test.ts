import { expect, it } from "vitest";
import { accessMessage, isTeamEmail, teamJoinMessage, teamPages, teamSummary, type TeamCard } from "./teamAccess";
it("recognizes team e-mails and copies the password of the function, never the one of the station", () => {
  expect(isTeamEmail("Locutor.interativafm@housemix.net")).toBe(true); expect(isTeamEmail("contato@interativafm.net")).toBe(false);
  expect(teamSummary(["logos", "shopping"])).toBe("Logos"); expect(teamSummary(["programas", "noticias", "agenda", "broadcast", "cenario", "enquete", "batalha"])).toMatch(/ e mais 2$/);
  expect(teamPages(["atendimento", "logos"]).has("chatbot")).toBe(true);
  expect(accessMessage({ profile: "opec", email: "opec.x@housemix.net", password: "Grade-6681", modules: [], computers: [] } as TeamCard)).toContain("opec.x@housemix.net\nGrade-6681");
  expect(accessMessage(null, "dono@radio.com")).toContain("dono@radio.com\na senha da rádio");
  expect(teamJoinMessage(new Error("Error invoking remote method: Error: team_refused"))).toMatch(/não conferem/);
});
