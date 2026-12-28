import { expect, it } from "vitest";
import { badHeadline, cleanHeadline, fitHeadline, headlineFrom, missingFacts, newsSubtitle } from "./newsText";
import { newsTheme } from "./newsThemes";
it("a headline never comes from the address of the page", () => {
  for (const bad of ["D13219.htm", "404", "Access Denied", "noticia-12", "index.php", "Just a moment..."]) expect(badHeadline(bad), bad).toBe(true);
  expect(badHeadline("Decreto nº 13.219")).toBe(false);
});
it("takes only the name of the site out", () => {
  expect(cleanHeadline("Chuva forte atinge Goiânia - Mais Goiás", "Mais Goiás")).toBe("Chuva forte atinge Goiânia");
  expect(cleanHeadline("Goiás - Vila Nova empatam no Serra Dourada", "Portal 6", "https://portal6.com.br/x")).toBe("Goiás - Vila Nova empatam no Serra Dourada");
  expect(cleanHeadline("G1 | Dólar fecha em queda | Economia", "g1")).toBe("Dólar fecha em queda");
  expect(cleanHeadline("Presidente sanciona lei — Agência Brasil", "Agência Brasil")).toBe("Presidente sanciona lei");
});
it("cuts at the end of an idea", () => {
  expect(fitHeadline("Prefeitura libera a Marginal Botafogo; motoristas devem redobrar a atenção na região", 60)).toBe("Prefeitura libera a Marginal Botafogo");
  const cut = fitHeadline("Governo anuncia novo valor do salário mínimo para o ano que vem", 48); expect(cut.length).toBeLessThanOrEqual(48); expect(cut).toBe("Governo anuncia novo valor do salário mínimo…");
  expect(fitHeadline("Salário sobe para R$ 1.743", 60)).toBe("Salário sobe para R$ 1.743");
});
it("the subtitle brings something else, and facts are checked", () => {
  const text = "O salário mínimo será de R$ 1.743,00 em janeiro.\n\nO valor por dia passa a ser de R$ 58,10, segundo o Ministério da Fazenda.";
  expect(newsSubtitle("Salário mínimo será de R$ 1.743 em janeiro", text.split("\n")[0], text, 160)).toBe("O valor por dia passa a ser de R$ 58,10, segundo o Ministério da Fazenda");
  expect(missingFacts("Salário mínimo vai a R$ 1.743\nValor por dia será de R$ 58,10", text)).toEqual([]);
  expect(missingFacts("Salário sobe para R$ 1.800, diz Haddad", text)).toEqual(["1.800", "Haddad"]);
});
it("the title of a law comes from the law", () => {
  const text = "DECRETO Nº 13.219, DE 23 DE DEZEMBRO DE 2026\n\nDispõe sobre o valor do salário mínimo a vigorar a partir de 1º de janeiro de 2027.\n\nO PRESIDENTE DA REPÚBLICA decreta";
  for (const title of ["D13219", "Presidência da República", "Decreto nº 13.219"]) expect(headlineFrom(title, text)).toBe("Decreto nº 13.219: valor do salário mínimo a partir de 1º de janeiro de 2027");
  expect(headlineFrom("Prefeitura de Goiânia abre concurso com 200 vagas", "Texto da notícia aqui")).toBe("Prefeitura de Goiânia abre concurso com 200 vagas");
  expect(headlineFrom("Prefeitura de Goiânia", "Vacinação contra a gripe começa na segunda-feira\n\nO texto")).toBe("Vacinação contra a gripe começa na segunda-feira");
});
it("finds the subject", () => { expect(newsTheme("Decreto define salário mínimo de 2027")).toBe("economia"); expect(newsTheme("Acidente na BR-060 deixa feridos")).toBe("transito"); expect(newsTheme("Bairro ganha praça nova")).toBe("geral"); });
