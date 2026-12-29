import { createHash } from 'node:crypto';

export const operationsDomains = Object.freeze({ agenda:'agenda_eventos',blitz:'blitz_promocionais',clients:'logos_patrocinadores' });
export const commercialDomains = Object.freeze({ citations: 'testemunhais', promotions: 'promocoes', campaigns: 'player_ads_campaigns' });
// Live studio control: connections, buttons (with their schedules) and per-program presets.
export const vmixDomains = Object.freeze({ 'vmix-connections':'vmix_connections','vmix-buttons':'custom_vmix_buttons','vmix-presets':'preset_commands' });
// Volatile caches of the last vMix poll: kept in the archived source, not in the working record.
export const vmixVolatileFields = ['last_state','last_inputs','last_synced_at'];
// Prize draws: prizes, winners and the stock given to each program.
export const sorteioDomains = Object.freeze({ 'sorteio-premios':'sorteio_premios','sorteio-sorteios':'sorteio_sorteios','sorteio-premio-programas':'sorteio_premio_programas' });
// Listeners are imported read-only and without sensitive registration data (CPF, e-mail,
// birth date, income...): the draws only need to identify and call the winner.
export const listenerFields = ['id','user_id','nome','telefone','cidade','pontuacao','banido','origem_cadastro','created_at','updated_at'];
export const listenerRow = row => Object.fromEntries(listenerFields.filter(field => row?.[field] !== undefined).map(field => [field, row[field]]));
// Audience history (listeners counted on the stream, per program): read-only in Plan A.
// Only the last 12 months are imported; the cloud keeps the whole series.
export const audienceDomains = Object.freeze({ 'audience-history':'audiencia_historico' });
export const audienceWindowMonths = 12;
// Player channels (audio, video and catalogs), as the original "Módulo player" screen stores them.
export const channelDomains = Object.freeze({ channels:'streaming_channels' });
export const channelImages = ['cover_url','background_url','logo_url'];
const channelTexts = ['name','url','type','catalog_name','classificacao_etaria','descricao','estudio','horario_inicio','horario_fim','numero_canal'];
function channelPatch(input) {
  const entries = Object.entries(input);
  return entries.length && entries.every(([key, value]) =>
    ['active','is_hd','is_stereo'].includes(key) ? typeof value === 'boolean' :
    key === 'sort_order' ? Number.isInteger(value) && value >= 0 && value <= 100000 :
    key === 'url' ? boundedText(value, 2048, true) && /^https?:\/\/\S+$/i.test(value.trim()) :
    key === 'name' || key === 'type' ? boundedText(value, 480, true) :
    channelImages.includes(key) || channelTexts.includes(key) ? value === null || boundedText(value, 8000) : false) ? input : null;
}
/** A complete channel from the old cloud, with only the fields of the screen. */
export function prepareChannel(row) {
  const fields = ['active','is_hd','is_stereo','sort_order','url','name','type', ...channelImages, ...channelTexts];
  return channelPatch(Object.fromEntries(fields.filter(field => row?.[field] !== undefined && (row[field] !== null || channelImages.includes(field) || channelTexts.includes(field)))
    .map(field => [field, row[field]])));
}
// Site (settings, news, categories, banners, server and history) and WhatsApp (flows, contacts, campaigns): one record each.
export const contentDomains = Object.freeze({ 'station-content':'site_config' });
export const contentKinds = ['site_config','site_noticias','site_categorias','site_banners','site_deploy_config','site_deploy_history','wa_flows','wa_contacts','wa_messages','wa_broadcasts',
  // Jornalismo: sources of the news, what the Auto Pauta brought and its settings (with the brand of the cards).
  'news_sources','news_pauta','news_auto',
  // The hours the programmes had before going to the full hour.
  'program_hours'];
function contentPatch(input) {
  const { kind, row } = input;
  return Object.keys(input).length === 2 && contentKinds.includes(kind) && row && typeof row === 'object' && !Array.isArray(row) &&
    JSON.stringify(row).length <= 131072 ? { kind, row } : null;
}
/** Domains the station may fill in by itself, without an imported copy. */
export const localFirstDomain = value => Object.hasOwn(interactionScreens, value) || Object.hasOwn(channelDomains, value) || Object.hasOwn(contentDomains, value);
export const commercialUuid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
export const broadcastId = "6b52c014-151a-42da-ae04-180a8498a917";
export const promoScreenId = '10a90eb3-dcb9-4477-a7cd-82a7749f6f63';
export const adsCategoriesId = '6b4c0de1-3701-43e1-9e05-98110e3592eb';
export const stationProfileId = '2408de17-978b-467f-96a8-0898cf09e2bc';
// Public station identity used by the ticker (socials, WhatsApp, time zone). Only
// these fields leave empresa_config; any other column stays in the cloud.
export const stationProfileFields = ['nome','instagram','facebook','youtube','site','telefone_participacao','timezone'];
export function stationProfileRows(row, owner) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return [];
  const data = Object.fromEntries(stationProfileFields
    .filter(field => typeof row[field] === 'string' && row[field].trim())
    .map(field => [field, row[field].trim().slice(0, 480)]));
  return [{ ...data, id: stationProfileId, user_id: owner }];
}
export const stationSettingsId = '70beb01c-ea85-4087-a149-77f61ab2e937';
// user_settings columns the live screens use in Plan A (vMix shortcuts, input
// mapping and legacy connection, weather location). Music, scene and ads
// settings already have their own local stores.
export const stationSettingsFields = ['vmix_shortcuts','vmix_input_mapping','vmix_url','vmix_user','vmix_pass','weather_city','weather_lat','weather_lon'];
export function stationSettingsRows(row, owner) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return [];
  const data = Object.fromEntries(stationSettingsFields.filter(field => row[field] !== undefined).map(field => [field, row[field]]));
  return [{ ...data, id: stationSettingsId, user_id: owner }];
}
// Poll, battle and quiz as the online House Mix screens store them (same columns); enquete.xml, batalha.xml,
// quiz.xml and geral.xml are rendered from these rows.
export const interactionScreens = Object.freeze({
  'poll-history':['pergunta','resposta1','resposta2','resposta3','resposta4','resposta_correta','data_enquete','horario_inicio','horario_fim'],
  'battle-history':['artista1_nome','artista1_musica','artista1_porcentagem','artista1_imagem','artista2_nome','artista2_musica',
    'artista2_porcentagem','artista2_imagem','data_batalha','horario_inicio','horario_fim'],
  'quiz-history':['pergunta','resposta1','resposta2','resposta3','resposta4','resposta_correta','data_quiz','horario_inicio','horario_fim',
    'explicacao','imagem_resposta'],
});
// Configurações da Empresa: the same empresa_config columns the original screen saves.
const companyFields = ['nome','cnpj','logo','background_url','endereco','telefone_comercial','telefone_participacao','cliente_desde','executiva_venda',
  'site','instagram','facebook','youtube','instagram_subs','facebook_subs','youtube_subs','video_stream_api_url','timezone','audio_sources'];
function companyPatch(input) {
  const entries = Object.entries(input);
  return entries.length && entries.every(([key, value]) => companyFields.includes(key) && (value === null ||
    (key === 'audio_sources' ? typeof value === 'object' && !Array.isArray(value) && Buffer.byteLength(JSON.stringify(value)) <= 16000 :
      key.endsWith('_subs') ? Number.isSafeInteger(value) : boundedText(value, 4000)))) ? input : null;
}
function interactionPatch(domain, input) {
  const entries = Object.entries(input);
  if (!entries.length || entries.some(([key, value]) => !interactionScreens[domain].includes(key) || !(
    /^data_/.test(key) ? day(value) : /^horario_/.test(key) ? clock(value) :
    /porcentagem$|^resposta_correta$/.test(key) ? value === null || Number.isFinite(value) : value === null || boundedText(value, 4000)))) return null;
  return input;
}
export const commercialDomain = value => typeof value === 'string' && (Object.hasOwn(interactionScreens,value) || ['station-profile','station-settings','ouvintes','ads-categories','presenters','promo-screen','broadcast','studio-web','studio-images','teleprompters'].includes(value) || Object.hasOwn(commercialDomains, value)||Object.hasOwn(operationsDomains,value)||Object.hasOwn(vmixDomains,value)||Object.hasOwn(sorteioDomains,value)||Object.hasOwn(audienceDomains,value)||Object.hasOwn(channelDomains,value)||Object.hasOwn(contentDomains,value));
export const presenterImages=['foto','background_url'];
export const commercialMediaFields = ['imagem_url', 'banner_l_url'];
export const localCommercialHash = value => typeof value === 'string' ? /^\/__housemix_program_media\/([a-f0-9]{64})$/.exec(value)?.[1] : undefined;
export const commercialDigest = record => createHash('sha256').update(JSON.stringify(record)).digest('hex');
export const commercialMediaLimit = 8 * 1024 * 1024;
// One record of a station (images are kept apart, in the local media). A larger one stops the copy and says which.
export const commercialRecordLimit = 4 * 1024 * 1024;

function day(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function boundedText(value, max, required = false) {
  return typeof value === 'string' && Buffer.byteLength(value) <= max && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(value) && (!required || Boolean(value.trim()));
}

const object = value => value && typeof value==='object' && !Array.isArray(value);
const within = (value,min,max) => Number.isFinite(value) && value>=min && value<=max;

function sceneContent(input, presets = true) {
  return object(input) && Object.entries(input).every(([name,value]) => {
    if (['gradient','artist','presenter','sponsors','autoGradient','presenterMotion','spectrum'].includes(name)) return typeof value==='boolean';
    if (['gradientStart','gradientEnd','spectrumColor'].includes(name)) return typeof value==='string' && /^#[0-9a-f]{6}$/i.test(value);
    if (name==='gradientAngle') return within(value,0,360);
    if (name==='spectrumStyle') return ['bars','wave','mirror'].includes(value);
    if (name==='spectrumHeight'||name==='spectrumY') return within(value,0,100);
    if (name==='placements') return object(value) && Object.entries(value).every(([kind,poses]) =>
      ['artist','presenter','sponsors'].includes(kind) && Array.isArray(poses) && poses.length<=12 &&
      poses.every(pose=>object(pose)&&Object.keys(pose).length===3&&within(pose.x,0,100)&&within(pose.y,0,100)&&within(pose.scale,10,300)));
    if (name==='programPresets') return presets && object(value) && Object.keys(value).length<=50 &&
      Object.entries(value).every(([id,preset])=>commercialUuid(id)&&sceneContent(preset,false));
    return false;
  });
}

function studioWebPatch(input) {
  const {nome,orientation,tv_count,content}=input;
  return Object.keys(input).length===4 && boundedText(nome,480,true) &&
    ['horizontal','vertical'].includes(orientation) && Number.isInteger(tv_count) && tv_count>=1 && tv_count<=12 &&
    sceneContent(content) ? {nome:nome.trim(),orientation,tv_count,content} : null;
}

const insertDays=new Set(["Domingo","Segunda","Terça","Quarta","Quinta","Sexta","Sábado"]);
function validBroadcastInserts(value) {
  if(!Array.isArray(value)||value.length>32)return false;
  const ids=new Set();
  return value.every(item=>{
    if(!object(item)||Object.keys(item).length!==11||!commercialUuid(item.id)||ids.has(item.id)||
        !boundedText(item.name,240,true)||!boundedText(item.imageUrl,2048,true)||
        !day(item.startDate)||!day(item.endDate)||item.endDate<item.startDate||
        typeof item.startTime!=="string"||typeof item.endTime!=="string"||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(item.startTime)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(item.endTime)||
        item.endTime<=item.startTime||!Number.isInteger(item.occurrencesPerDay)||!within(item.occurrencesPerDay,1,100)||
        !Number.isInteger(item.durationSeconds)||!within(item.durationSeconds,1,3600)||typeof item.enabled!=="boolean"||
        !Array.isArray(item.weekdays)||!item.weekdays.length||item.weekdays.length>7||
        new Set(item.weekdays).size!==item.weekdays.length||item.weekdays.some(name=>!insertDays.has(name)))return false;
    ids.add(item.id);
    return true;
  });
}
function broadcastPatch(input) {
  const booleans=['tickerNews','tickerWeather','tickerQuotes','tickerSocials','tickerUnitario','tickerRssEnabled','showQrCode',
    'useCustomAssuntoBg','aSeguirEnabled','aSeguirShowPrograma','aSeguirShowLogoPrograma','aSeguirShowHorario','aSeguirShowLocutor','aSeguirShowFotoLocutor'];
  const entries=Object.entries(input);
  if (!entries.length || !entries.every(([key,value])=>{
    if (booleans.includes(key)) return typeof value==='boolean';
    if (['assunto','ticker','locutor_override','aSeguirForceUntil','aSeguirLastSentAt'].includes(key)) return boundedText(value,4000);
    if (key==='assuntoBgUrl') return boundedText(value,2048);
    if (key==='manualInserts') return validBroadcastInserts(value);
    if (key==='insertLiveManualUntil') return typeof value==='string'&&value.length<=35&&Number.isFinite(Date.parse(value));
    if (key==='manualInsertNowId') return commercialUuid(value);
    if (key==='manualInsertNowUntil') return typeof value==='string'&&value.length<=35&&Number.isFinite(Date.parse(value));
    if (key==='aSeguirPulse') {
      if (!object(value)||Object.keys(value).length!==3||!['next','later'].includes(value.mode)||
          typeof value.triggered_at!=='string'||typeof value.expires_at!=='string') return false;
      const start=Date.parse(value.triggered_at),end=Date.parse(value.expires_at);
      return Number.isFinite(start)&&end-start===45000;
    }
    if (key==='tituloMode') return ['simples','web'].includes(value);
    if (key==='tickerRssUrl') return value===''||(boundedText(value,2048)&&webLink(value));
    if (key==='tickerNewsRoteiroId') return value===''||commercialUuid(value);
    if (key==='tickerSocialTypes') return Array.isArray(value)&&value.length<=8&&value.every(type=>boundedText(type,32,true));
    if (key==='assuntoBgProgramaIds') return Array.isArray(value)&&value.length<=64&&value.every(commercialUuid);
    if (key==='aSeguirLeadSeconds'||key==='aSeguirRefreshSeconds') return Number.isInteger(value)&&within(value,0,3600);
    return false;
  })) return null;
  return input;
}

// Validate only fields editable in the existing forms. Identity, other legacy
// fields, original media metadata and links are preserved by merging on write.
const optionalText=(value,max)=>value===null||boundedText(value,max);
const jsonSize=value=>Buffer.byteLength(JSON.stringify(value));
function vmixCommands(value){
  return Array.isArray(value)&&value.length<=200&&value.every(object)&&jsonSize(value)<=40*1024;
}
function pick(input,rules){
  if(Object.keys(input).some(key=>!Object.hasOwn(rules,key)))return null;
  for(const [key,valid] of Object.entries(rules))if(Object.hasOwn(input,key)&&!valid(input[key]))return null;
  return Object.fromEntries(Object.entries(input).map(([key,value])=>[key,typeof value==='string'&&key!=='password'&&key!=='vmix_pass'?value.trim():value]));
}
const shortcutMap=v=>v===null||(object(v)&&Object.keys(v).length<=500&&Object.values(v).every(x=>x===null||['string','number','boolean'].includes(typeof x)||object(x))&&jsonSize(v)<=64*1024);
const coordinate=limit=>v=>v===null||(typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=limit);
export function stationSettingsPatch(input){
  if(!Object.keys(input).length)return null;
  return pick(input,{
    vmix_shortcuts:shortcutMap,vmix_input_mapping:shortcutMap,
    vmix_url:v=>v===null||v===''||(boundedText(v,512,true)&&/^https?:\/\/[^\s/?#]+[^\s]*$/i.test(v.trim())),
    vmix_user:v=>optionalText(v,120),vmix_pass:v=>optionalText(v,240),
    weather_city:v=>optionalText(v,160),weather_lat:coordinate(90),weather_lon:coordinate(180),
    // Cenário Interativo and Link Bio keep their whole form in one field, as the online tables did.
    cenario_config:v=>v===null||(object(v)&&jsonSize(v)<=512*1024),
    link_bio:v=>v===null||(object(v)&&jsonSize(v)<=128*1024),
    // Photos of the station for the news, by subject: references to images already in the database.
    news_photos:v=>v===null||(object(v)&&Object.keys(v).length<=20&&Object.values(v).every(list=>Array.isArray(list)&&list.length<=60&&list.every(url=>Boolean(localCommercialHash(url))))),
  });
}
const nullableUuid=v=>v===null||commercialUuid(v);
const nullableTime=v=>v===null||(typeof v==='string'&&v.length<=40&&Number.isFinite(Date.parse(v)));
const count=(min,max)=>v=>Number.isInteger(v)&&v>=min&&v<=max;
export function sorteioPatch(domain,input){
  if(!Object.keys(input).length)return null;
  const image=v=>v===null||v===''||Boolean(localCommercialHash(v))||(boundedText(v,2048)&&/^(?:https?:)?\/\//i.test(v));
  if(domain==='sorteio-premios')return pick(input,{
    nome:v=>boundedText(v,240,true),descricao:v=>optionalText(v,2000),imagem_url:image,
    quantidade_estoque:count(0,1000000),dias_validade:count(1,3650),ativo:v=>typeof v==='boolean',programa_id:nullableUuid});
  if(domain==='sorteio-premio-programas')return pick(input,{
    premio_id:commercialUuid,programa_id:commercialUuid,quantidade:count(0,1000000)});
  return pick(input,{
    premio_id:commercialUuid,ouvinte_id:nullableUuid,nome_ganhador:v=>boundedText(v,240,true),telefone_ganhador:v=>optionalText(v,64),
    observacoes:v=>optionalText(v,2000),programa_id:nullableUuid,programa_nome:v=>optionalText(v,240),apresentador_nome:v=>optionalText(v,240),
    entrega_token:v=>boundedText(v,128,true),entrega_pin:v=>optionalText(v,16),data_sorteio:nullableTime,data_expiracao:nullableTime,
    data_entrega:nullableTime,entrega_registrada_em:nullableTime,entregue:v=>typeof v==='boolean',expirado:v=>typeof v==='boolean',
    foto_entrega_url:v=>optionalText(v,2048)});
}
export function vmixPatch(domain,input){
  if(domain==='vmix-connections')return pick(input,{
    name:v=>boundedText(v,120,true),
    url:v=>boundedText(v,512,true)&&/^https?:\/\/[^\s/?#]+[^\s]*$/i.test(v.trim()),
    username:v=>optionalText(v,120),password:v=>optionalText(v,240),is_default:v=>typeof v==='boolean',
    ndi_sources:v=>Array.isArray(v)&&v.length<=500&&jsonSize(v)<=32*1024,
  });
  if(domain==='vmix-buttons')return pick(input,{
    nome:v=>boundedText(v,480,true),category:v=>boundedText(v,120),color:v=>optionalText(v,32),
    icon:v=>optionalText(v,64),shortcut:v=>optionalText(v,32),commands:vmixCommands,
    estudio:v=>optionalText(v,120),horario:v=>v===null||v===''||clock(v),
    dias_semana:v=>v===null||Array.isArray(v)&&v.length<=7&&v.every(d=>boundedText(d,16,true)),
    data_especifica:v=>v===null||day(v),
  });
  if(domain==='vmix-presets')return pick(input,{
    programa_id:commercialUuid,commands:vmixCommands,custom_horario:v=>v===null||v===''||clock(v),
  });
  return null;
}

// Cadastro de Ouvintes: the same columns the original screen saves.
function listenerPatch(input){
  if(!Object.keys(input).length)return null;
  return pick(input,{
    nome:v=>boundedText(v,240,true),cpf:v=>optionalText(v,32),telefone:v=>optionalText(v,64),email:v=>optionalText(v,254),
    setor:v=>optionalText(v,160),cidade:v=>optionalText(v,160),data_nascimento:v=>v===null||day(v),escolaridade:v=>optionalText(v,80),
    renda:v=>optionalText(v,80),sexo:v=>optionalText(v,40),pontuacao:v=>v===null||Number.isFinite(v)&&Math.abs(v)<=1e9,
    origem_cadastro:v=>optionalText(v,80),banido:v=>typeof v==='boolean',banido_at:nullableTime,banido_motivo:v=>optionalText(v,2000),
    created_at:nullableTime,
  });
}

export function commercialPatch(domain, input) {
  if (!commercialDomain(domain) || !input || typeof input !== 'object' || Array.isArray(input)) return null;
  if (Object.hasOwn(interactionScreens,domain)) return interactionPatch(domain,input);
  if (domain === 'channels') return channelPatch(input);
  if (domain === 'station-content') return contentPatch(input);
  if (domain === 'station-profile') return companyPatch(input);
  if (domain === 'station-settings') return stationSettingsPatch(input);
  if (domain === 'ouvintes') return listenerPatch(input);
  if (Object.hasOwn(sorteioDomains,domain)) return sorteioPatch(domain,input);
  if (Object.hasOwn(audienceDomains,domain)) return null; // read-only in Plan A: history imported from the cloud
  if (Object.hasOwn(vmixDomains,domain)) return vmixPatch(domain,input);
  if(domain==='broadcast')return broadcastPatch(input);
  if(domain==='teleprompters'){
    if(Object.keys(input).length===2&&boundedText(input.texto_atual,24000)&&typeof input.is_html==='boolean')
      return {texto_atual:input.texto_atual,is_html:input.is_html};
    if(Object.keys(input).length!==3||!boundedText(input.nome,480,true)||
      !boundedText(input.estudio,120,true)||typeof input.ativo!=='boolean')return null;
    return {nome:input.nome.trim(),estudio:input.estudio.trim(),ativo:input.ativo};
  }
  if(domain==='studio-images'){
    const {nome,rows,cols,programa_ids,art}=input;
    if(Object.keys(input).some(key=>!['nome','rows','cols','programa_ids','art'].includes(key))||
       !boundedText(nome,480,true)||!Number.isInteger(rows)||!Number.isInteger(cols)||!within(rows,1,20)||!within(cols,1,20)||
       !Array.isArray(programa_ids)||programa_ids.length>64||!programa_ids.every(commercialUuid)||
       new Set(programa_ids).size!==programa_ids.length||(art!==undefined&&art!==''&&!localCommercialHash(art)))return null;
    return {...input,nome:nome.trim()};
  }
  if(domain==='studio-web')return studioWebPatch(input);
  if(domain==='promo-screen'){
    const colors=['bg_color','gradient_color_a','gradient_color_b','btn_color_a','btn_color_b',
      'btn_text_color','card_border_color','header_text_color'];
    const fields=[...colors,'bg_type','bg_image_url','bg_opacity','gradient_angle','card_style','show_audience'];
    if(Object.keys(input).some(key=>!fields.includes(key))||
       colors.some(key=>!/^#[a-f0-9]{6}$/i.test(input[key]))||
       !['cor','imagem','degrade'].includes(input.bg_type)||
       !['rounded','sharp','pill'].includes(input.card_style)||
       !Number.isFinite(input.bg_opacity)||input.bg_opacity<0||input.bg_opacity>100||
       !Number.isFinite(input.gradient_angle)||input.gradient_angle<0||input.gradient_angle>360||
       (input.bg_image_url!==''&&!localCommercialHash(input.bg_image_url)&&!boundedText(input.bg_image_url,2048))||
       typeof input.show_audience!=='boolean')return null;
    return Object.fromEntries(fields.map(key=>[key,input[key]]));
  }
  if(domain==='clients'){
    const fields=['nome','nome_empresarial','cnpj','cep','endereco','cidade','estado','telefone','whatsapp_responsavel',
      'cliente_desde','nome_contato','email_cobranca','categoria'];
    const sponsorFields=['logo_url','programa_id','data_final','excluido','excluido_at'];
    if(Object.keys(input).some(field=>!fields.includes(field)&&field!=='ativo'&&!sponsorFields.includes(field))||
       (Object.hasOwn(input,'logo_url')&&!localCommercialHash(input.logo_url))||
       (input.programa_id!=null&&!commercialUuid(input.programa_id))||
       (input.data_final!=null&&!day(input.data_final))||
       (Object.hasOwn(input,'excluido')&&typeof input.excluido!=='boolean')||
       (input.excluido_at!=null&&(typeof input.excluido_at!=='string'||!Number.isFinite(Date.parse(input.excluido_at))))||
       typeof input.ativo!=='boolean'||fields.some(field=>Object.hasOwn(input,field)&&!boundedText(input[field],480,field==='nome'))||
       (input.cliente_desde&&!day(input.cliente_desde)))return null;
    return Object.fromEntries(Object.entries(input).map(([key,value])=>[key,typeof value==='string'?value.trim():value]));
  }
  if(domain==='agenda'||domain==='blitz')return operationsPatch(domain,input);
  if(domain==='campaigns')return campaignPatch(input);
  if(domain==='presenters'){
    const fields=['nome','cargo','categoria','instagram','whatsapp'];
    if(!boundedText(input.nome,480,true)||!fields.slice(1).every(field=>boundedText(input[field],480))||
      typeof input.ativo!=='boolean'||Object.keys(input).some(field=>![...fields,...presenterImages,'ativo'].includes(field))||
      presenterImages.some(field=>input[field]!==undefined&&input[field]!==null&&!localCommercialHash(input[field])))return null;
    return {...input,nome:input.nome.trim()};
  }
  if (domain === 'ads-categories') {
    const kinds = new Set(['music','promos','spot','intercom','news','sports','sbs','custom']);
    const ids = new Set(), names = new Set();
    if (Object.keys(input).length !== 1 || !Array.isArray(input.categories) || input.categories.length > 150) return null;
    for (const row of input.categories) {
      if (!row || !kinds.has(row.kind) || (!commercialUuid(row.id) && (row.id === 'custom' || !kinds.has(row.id))) ||
          !boundedText(row.name, 400, true) || row.name.trim().length > 100 ||
          (row.deleted !== undefined && typeof row.deleted !== 'boolean') || ids.has(row.id)) return null;
      const name = row.name.trim().toLocaleLowerCase('pt-BR');
      if (!row.deleted && names.has(name)) return null;
      ids.add(row.id);
      if (!row.deleted) names.add(name);
    }
    return {categories:input.categories.map(({id,name,kind,deleted}) => ({id,name:name.trim(),kind,deleted:deleted === true}))};
  }
  if (!boundedText(input.texto, 24_000, true) || !day(input.data_inicio) || !day(input.data_fim) || input.data_inicio > input.data_fim) return null;
  const common = { texto: input.texto.trim(), data_inicio: input.data_inicio, data_fim: input.data_fim };
  if (domain === 'citations') {
    if (Object.keys(input).some(k => !['texto','data_inicio','data_fim','programa_ids'].includes(k)) ||
        !Array.isArray(input.programa_ids) || input.programa_ids.length > 100 || !input.programa_ids.every(commercialUuid)) return null;
    const ids = [...new Set(input.programa_ids.map(value => value.toLowerCase()))];
    return { ...common, programa_ids: ids, programa_id: ids[0] ?? null };
  }
  if (Object.keys(input).some(k => !['texto','data_inicio','data_fim','nome','oferecimento',...commercialMediaFields].includes(k)) ||
      !boundedText(input.nome, 480, true) || !boundedText(input.oferecimento, 480)) return null;
  const patch = { ...common, nome: input.nome.trim(), oferecimento: input.oferecimento.trim() };
  for (const field of commercialMediaFields) {
    if (input[field] !== null && !boundedText(input[field], 16_384)) return null;
    patch[field] = input[field] || null;
  }
  return Buffer.byteLength(JSON.stringify(patch)) <= 48 * 1024 ? patch : null;
}

const placements=new Set(["home_banner","cover_ads","background_ads","naming_rights","chat_ads","poll_ads","history_ads",
  "weather_ads","lyrics_ads","splash_sponsor","pause_ads","preroll_audio","preroll_video","smart_break_audio",
  "smart_break_video","product","interactivity_ads"]);

const clock=value=>typeof value==="string"&&/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value);
function operationsPatch(domain,input){
  const dateFields=domain==="blitz"?["dia"]:["data","periodo_inicio","periodo_fim"];
  const timeFields=domain==="blitz"?["horario","horario_fim"]:["horario_gravacao","horario_gravacao_fim"];
  const textFields=domain==="blitz"?["cliente","equipe","observacoes"]:
    ["local","descricao","recorrencia","prioridade","status","tipo_evento","youtube_titulo","youtube_descricao","edicao_notas"];
  const allowed=[...dateFields,...timeFields,...textFields,...(domain==="blitz"?["realizada"]:
    ["programa_id","youtube_url","artes_urls","excecoes","edicao_concluida","participantes"])];
  if(!Object.keys(input).length||Object.keys(input).some(field=>!allowed.includes(field))||
     dateFields.some(field=>input[field]!=null&&!day(input[field]))||
     timeFields.some(field=>input[field]!=null&&!clock(input[field]))||
     textFields.some(field=>input[field]!=null&&!boundedText(input[field],16000))||
     Buffer.byteLength(JSON.stringify(input))>40*1024)return null;
  if(domain==="blitz"){
    if(Object.hasOwn(input,"realizada")&&typeof input.realizada!=="boolean")return null;
    if(Object.hasOwn(input,"cliente")&&!boundedText(input.cliente,480,true))return null;
    return input;
  }
  if((input.programa_id!=null&&!commercialUuid(input.programa_id))||
     (input.youtube_url!=null&&!webLink(input.youtube_url))||
     (input.artes_urls!=null&&(!Array.isArray(input.artes_urls)||input.artes_urls.length>12||
       input.artes_urls.some(url=>!localCommercialHash(url)&&(!boundedText(url,2048)||!webLink(url)))))||
     (Object.hasOwn(input,"edicao_concluida")&&typeof input.edicao_concluida!=="boolean")||
     (input.excecoes!=null&&(!Array.isArray(input.excecoes)||input.excecoes.length>500||
       input.excecoes.some(value=>!value||!(value.data==="__meta__"||day(value.data)))))||
     (input.participantes!=null&&(!Array.isArray(input.participantes)||input.participantes.length>100||
       input.participantes.some(p=>!p||!boundedText(p.nome,480,true)||!boundedText(p.instagram??"",480)||
         (p.id!=null&&!commercialUuid(p.id))))))return null;
  return input;
}
export function validAdsMeasurement(placement,event){
  if(!placements.has(placement))return false;
  if(["impression","qr_open","click"].includes(event))return true;
  return /^(?:preroll|smart_break)_(?:audio|video)$/.test(placement)&&
    ["started","completed","interrupted"].includes(event);
}
function webLink(value){
  if(value==="")return true;
  try{const url=new URL(value);return typeof value==="string"&&["https:","http:"].includes(url.protocol)&&!url.username&&!url.password;}
  catch{return false;}
}
const mediaFields=["url","backgroundUrl","productImage"];
export function campaignMediaReferences(media){
  return (Array.isArray(media)?media:[]).flatMap(row=>row&&typeof row==="object"?[
    ...mediaFields.filter(field=>typeof row[field]==="string").map(field=>({row,field})),
    ...["sbsEntry","sbsExit"].flatMap(group=>(Array.isArray(row[group])?row[group]:[])
      .filter(clip=>typeof clip?.url==="string").map(clip=>({row:clip,field:"url"}))),
  ]:[]);
}
export function campaignMediaHashes(media){
  return [...new Set(campaignMediaReferences(media).map(({row,field})=>localCommercialHash(row[field])).filter(Boolean))];
}
function campaignPatch(input){
  const {client,name,start_date,end_date,active,program_ids,media}=input;
  if(Object.keys(input).length===1&&typeof active==="boolean")return {active};
  if(Object.keys(input).some(key=>!["client","name","start_date","end_date","active","program_ids","media"].includes(key))||
     !boundedText(client,480,true)||!boundedText(name,480,true)||!day(start_date)||!day(end_date)||start_date>end_date||
     typeof active!=="boolean"||!Array.isArray(program_ids)||program_ids.length>100||!program_ids.every(commercialUuid)||
     !Array.isArray(media)||!media.length||media.length>25)return null;
  const reference=value=>value===""||!!localCommercialHash(value);
  for(const row of media){
    if(!row||!placements.has(row.placement)||!reference(row.url)||!boundedText(row.link,4096)||!webLink(row.link)||
       typeof row.clickable!=="boolean"||!Number.isFinite(row.duration)||row.duration<0||row.duration>3600||
       !Number.isFinite(row.order)||mediaFields.slice(1).some(field=>row[field]!==undefined&&!reference(row[field])))return null;
    for(const field of ["sbsEntry","sbsExit"]){
      if(row[field]!==undefined&&(!Array.isArray(row[field])||row[field].length>30||
        row[field].some(clip=>!clip||!reference(clip.url)||!Number.isFinite(clip.duration)||clip.duration<0||clip.duration>3600)))return null;
    }
  }
  return Buffer.byteLength(JSON.stringify(input))<=48*1024?
    {client:client.trim(),name:name.trim(),start_date,end_date,active,program_ids:[...new Set(program_ids)],media}:null;
}

export function campaignMediaType(bytes, declared){
  const image=commercialImageType(bytes,declared);
  if(image)return image;
  if(!Buffer.isBuffer(bytes)||bytes.length<12||bytes.length>commercialMediaLimit)return null;
  if((declared==="audio/mp4"||declared==="video/mp4")&&bytes.toString("ascii",4,8)==="ftyp")return declared;
  if(declared==="audio/mpeg"&&(bytes.toString("ascii",0,3)==="ID3"||(bytes[0]===255&&(bytes[1]&0xe0)===0xe0)))return declared;
  if(declared==="audio/aac"&&bytes[0]===255&&(bytes[1]&0xf6)===0xf0)return declared;
  return null;
}

// The upload never trusts an extension or the browser-provided MIME alone.
export function commercialImageType(bytes, declared) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 12 || bytes.length > commercialMediaLimit) return null;
  let mime = null;
  if (bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) mime = 'image/png';
  else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) mime = 'image/jpeg';
  else if (['GIF87a','GIF89a'].includes(bytes.toString('ascii',0,6))) mime = 'image/gif';
  else if (bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP') mime = 'image/webp';
  else if (bytes.toString('ascii',4,8) === 'ftyp' && ['avif','avis'].includes(bytes.toString('ascii',8,12))) mime = 'image/avif';
  return mime && mime === declared ? mime : null;
}

export function commercialDisplay(record, media = record) {
  const { id, user_id, ...data } = record;
  for (const field of commercialMediaFields) {
    if (Object.hasOwn(media, field)) data[field] = media[field];
  }
  if(Array.isArray(media.media))data.media=media.media;
  if(Array.isArray(media.artes_urls))data.artes_urls=media.artes_urls;
  if (Buffer.byteLength(JSON.stringify(data)) > commercialRecordLimit) throw new Error('commercial_record_capacity_exceeded');
  return data;
}
