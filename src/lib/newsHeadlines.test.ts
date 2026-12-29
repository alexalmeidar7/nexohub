import {describe,expect,it} from "vitest";
import {applyHeadlines,canAdjust,checkHeadlines,type HeadlineNews} from "./newsHeadlines";
import {cleanArticle} from "./newsText";
const title="Lula diz que ações militares dos EUA contra Cuba são “inaceitáveis” e afrontam paz";
const text="O presidente Lula disse que as ações militares dos Estados Unidos contra Cuba são inaceitáveis e afrontam a paz. Aeronaves de guerra bombardearam instalações em Havana na madrugada desta segunda-feira.";
const news=(more={}):HeadlineNews=>({titulo:title,link:"https://x.com/a",texto_materia:text,...more});
const good={short:"Lula critica ataques a Cuba",subtitle:"Presidente chama ação militar dos EUA de inaceitável e diz que afronta a paz",long:"Lula diz que ações dos EUA contra Cuba são inaceitáveis."};
const on={subtitleEnabled:true,titleLimit:45,subtitleLimit:160},off={subtitleEnabled:false,titleLimit:90,subtitleLimit:160};
describe("título e subtítulo",()=>{
  it("liga e desliga sem perder nada",()=>{
    const ready={...news(),manchetes:checkHeadlines(news(),good)!};
    const a=applyHeadlines(ready,on);expect([a.titulo,a.subtitulo]).toEqual([good.short,good.subtitle]);
    const b=applyHeadlines(a,off);expect(b.titulo).toBe("Lula diz que ações dos EUA contra Cuba são inaceitáveis");
    expect(applyHeadlines(b,on).titulo).toBe(good.short);
  });
  it("sem a IA, o título inteiro do site volta ao desligar",()=>{
    const a=applyHeadlines(news(),on);expect(a.titulo.length).toBeLessThanOrEqual(45);expect(a.subtitulo).toContain("Havana");
    expect(applyHeadlines(a,off).titulo).toBe(title);
  });
  it("não mexe no que a pessoa escreveu",()=>{
    const ready={...news(),manchetes:checkHeadlines(news(),good)!},typed={...applyHeadlines(ready,on),titulo:"Meu título"};
    expect(applyHeadlines(typed,off).titulo).toBe("Meu título");expect(applyHeadlines({...typed,subtitulo:"Meu subtítulo"},on).subtitulo).toBe("Meu subtítulo");
    expect(applyHeadlines({titulo:"Escrito à mão",texto_materia:text},on).titulo).toBe("Escrito à mão");expect(canAdjust(news({titulo:"Tempo"}))).toBe(false);
  });
  it("recusa mais de 5 palavras e o que não está na notícia",()=>{
    expect(checkHeadlines(news(),{...good,short:"Lula critica os ataques contra Cuba"})).toBeNull();
    expect(checkHeadlines(news(),{...good,subtitle:"Ataque deixou 45 mortos"})).toBeNull();expect(checkHeadlines(news(),{...good,long:""})).toBeNull();
  });
  it("tira as chamadas do site da matéria",()=>{
    expect(cleanArticle("Lula disse que não aceita.\n\nContinua depois da publicidade\n\nA reportagem mostrou o caso.\n(Reportagem de Lisandra Paraguassu;Texto de Alexandre Caverni;Edição de André Romani)\nInscreva-se gratuitamente e receba em primeira mão a manchete de amanhã do InfoMoney\nParticipe da campanha de vacinação no sábado."))
      .toBe("Lula disse que não aceita.\n\nA reportagem mostrou o caso.\nParticipe da campanha de vacinação no sábado.");
  });
});
