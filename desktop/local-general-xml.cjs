"use strict";
// Input comes from renderBroadcastXml after the native PNG resolver.
// Keep the station's other sections, including custom vMix bindings.
function generalXml(previous,broadcast,slug){
  if(!/^[a-z0-9_-]+$/i.test(slug))throw Error("invalid_slug");
  const source=broadcast.split("<a_seguir>")[0];
  const get=name=>new RegExp("<"+name+">([^<]*)</"+name+">").exec(source)?.[1]||"";
  if(!source.includes("<programa_nome>")||!get("xml_atualizado_em"))throw Error("invalid_broadcast");
  const start=get("programa_inicio"),end=get("programa_fim");
  const program={nome:get("programa_nome"),horario_inicio:start,horario_fim:end,
    horario_formatado:start&&end?start+" às "+end:"",estudio:get("programa_estudio"),
    classificacao_etaria:get("programa_classificacao"),logo_url:get("programa_logo")};
  const presenter={nome:get("locutor_nome"),foto_url:get("locutor_foto"),instagram:get("locutor_social")};
  const music={titulo:get("musica_titulo"),artista:get("musica_artista"),texto_completo:get("musica_atual")};
  let xml=previous||'<?xml version="1.0" encoding="UTF-8"?>\n<geral><gerado_em></gerado_em><estacao><slug>'+slug+
    '</slug><timezone>America/Sao_Paulo</timezone></estacao><no_ar></no_ar></geral>';
  if(!/<geral>[\s\S]*<no_ar>[\s\S]*<\/no_ar>[\s\S]*<\/geral>\s*$/.test(xml)||/<!DOCTYPE|<!ENTITY/i.test(xml))
    throw Error("invalid_existing_general");
  function update(section,name,value){
    const tag="<"+name+">"+value+"</"+name+">";
    const re=new RegExp("<"+name+"(?:\\s*/>|>[^<]*</"+name+">)");
    return re.test(section)?section.replace(re,()=>tag):section+tag;
  }
  xml=xml.replace(/<no_ar>([\s\S]*?)<\/no_ar>/,(_,content)=>{
    for(const [kind,values] of Object.entries({programa_atual:program,apresentador_atual:presenter,musica_atual:music})){
      const re=new RegExp("<"+kind+">([\\s\\S]*?)</"+kind+">");
      let section=re.exec(content)?.[1]||"";
      for(const [name,value] of Object.entries(values))section=update(section,name,value);
      const next="<"+kind+">"+section+"</"+kind+">";
      content=re.test(content)?content.replace(re,()=>next):content+next;
    }
    return "<no_ar>"+content+"</no_ar>";
  });
  for(const [name,value] of Object.entries(program)){
    const flat="programa_atual_"+name;
    if(xml.includes("<"+flat+">"))xml=update(xml,flat,value);
  }
  if(xml===previous)return xml;
  return xml.replace(/<gerado_em>[^<]*<\/gerado_em>/,()=>"<gerado_em>"+get("xml_atualizado_em")+"</gerado_em>");
}
module.exports={generalXml};
