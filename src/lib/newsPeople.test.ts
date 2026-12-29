import {expect,it} from "vitest";
import {photoSubject} from "./newsPeople";
it("procura quem está no título",()=>{
  expect(photoSubject("Lula diz que ações militares dos EUA contra Cuba são “inaceitáveis”")).toBe("Luiz Inácio Lula da Silva");
  expect(photoSubject("Flávio Bolsonaro critica governo Lula")).toBe("Flávio Bolsonaro");
  expect(photoSubject("Trump recebe Lula na Casa Branca")).toBe("Donald Trump");
  expect(photoSubject("Presidente do BC, Galípolo fala sobre juros")).toBe("Gabriel Galípolo");
  expect(photoSubject("Dólar fecha em alta após fala de Ribeiro","O economista Carlos Ribeiro disse que o dólar subiu.")).toBe("Carlos Ribeiro");
  expect(photoSubject("Chuva alaga ruas de Goiânia")).toBe("Goiânia");
  expect(photoSubject("Dino vota por manter prisão")).toBe("Flávio Dino");
  expect(photoSubject("Preço da gasolina sobe","O preço da gasolina subiu.")).toBe("");
  expect(photoSubject("Cantora morre aos 78 anos","","Rita Lee")).toBe("Rita Lee");
});
