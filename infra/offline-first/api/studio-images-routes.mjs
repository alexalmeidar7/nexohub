import {stationZone} from "./station-zone.mjs";
import {onAir,escapeXml} from "./broadcast-routes.mjs";

const template = (name,url) => [
  "    <template>",
  `      <nome>${escapeXml(name)}</nome>`,
  `      <url>${escapeXml(url)}</url>`,
  `      <background_url>${escapeXml(url)}</background_url>`,
  "    </template>",
];

export function studioImagesXml(programs,groups,now=new Date(),timezone="America/Sao_Paulo") {
  const isFm=program=>typeof program.estudio==="string"&&program.estudio.toLowerCase().includes("fm");
  const program=onAir(programs.filter(isFm),now,timezone).current??onAir(programs,now,timezone).current;
  const image=count=>{
    if(!program)return "";
    const group=groups.find(row=>Number(row.rows)*Number(row.cols)===count&&
      Array.isArray(row.programa_ids)&&row.programa_ids.includes(program.id));
    return group?.hash ? `/v1/programs/media/${group.hash}.png` : "";
  };
  return ['<?xml version="1.0" encoding="UTF-8"?>',"<cenarios_estudio>","  <templates>",
    ...template("TVS ATRAS CONVIDADOS",image(4)),...template("TVS ATRAS ANCORA",image(2)),
    "  </templates>","</cenarios_estudio>"].join("\n");
}

export function registerStudioImagesRoutes(route,db,canPublish) {
  route("get","/v1/programs/studio-images.xml",async(req,res,tenant)=>{
    const snapshot=await db.begin("isolation level repeatable read read only",async tx=>{
      if(canPublish&&!await canPublish(tx,req,tenant))return null;
      const programs=await tx`SELECT id,data FROM housemix_local_programs WHERE tenant_id=${tenant}`;
      const groups=await tx`SELECT g.data,m.sha256 AS hash FROM housemix_commercial_records g
        JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(g.data->'tvs')='array'
          THEN g.data->'tvs' ELSE '[]'::jsonb END) AS tv(value)
          ON tv.value->>'posicao'='0'
        JOIN housemix_station_media m ON m.tenant_id=g.tenant_id AND m.mime LIKE 'image/%'
          AND tv.value->>'imagem_url'='/__housemix_program_media/' || m.sha256
        WHERE g.tenant_id=${tenant} AND g.domain='studio-images' AND NOT g.inactive
        ORDER BY g.data->>'created_at' ASC NULLS LAST,g.id`;
      return {programs:programs.map(row=>({...row.data,id:row.id})),groups:groups.map(row=>({...row.data,hash:row.hash})),timezone:await stationZone(tx,tenant)};
    });
    if(!snapshot)return res.status(409).json({error:"station_authority_frozen"});
    return res.type("application/xml").send(studioImagesXml(snapshot.programs,snapshot.groups,new Date(),snapshot.timezone));
  });
}
