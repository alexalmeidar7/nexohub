import assert from "node:assert/strict";import {test} from "node:test";import {renderGeralXml} from "../vmix-xml.mjs";
const now=new Date("2026-12-29T15:00:00Z");
const xml=subtitleEnabled=>renderGeralXml({scripts:[{id:"1",programa_nome:"Jornal",estudio:"ESTÚDIO FM",data_programa:"2026-12-29",horario:"12:00",subtitulo:"express_xml::local_1",
  participantes:JSON.stringify({headlineSettings:{subtitleEnabled},escaladaList:[{titulo:"Lula critica ataques"}],blocos:[{noticias:[{titulo:"Lula critica ataques",subtitulo:"Ação afronta a paz"}]}]})}]},now);
test("geral.xml carries the subtitle of the news and of the opening, never the internal address",()=>{const x=xml(true);assert.equal(x.match(/<roteiro_\w+_subtitulo>Ação afronta a paz</g)?.length,2);assert.doesNotMatch(x,/express_xml/);});
test("turned off, the field stays, empty",()=>{const x=xml(false);assert.equal(x.match(/<roteiro_(?:escalada_item_1|blocos_bloco_1_noticia_1)_subtitulo><\//g)?.length,2);});
