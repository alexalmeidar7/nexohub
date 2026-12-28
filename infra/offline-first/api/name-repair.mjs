// Names saved long ago with the accent already lost ("Z\uFFFD NETO"). The right letter comes from names the station
// already has and from the text of the curiosity itself. Without certainty nothing is invented: the name stays as it is.
const LOST = "\uFFFD", lower = value => String(value ?? "").normalize("NFC").trim().toLocaleLowerCase("pt-BR").replace(/\s+/g, " ");
export const isBroken = value => String(value ?? "").includes(LOST);
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Each lost character was one or two bytes of one accented letter; two in a row may be the same letter.
const pattern = value => new RegExp("^" + value.split(/(\uFFFD+)/).map(part => part[0] === LOST ? `[^\\x00-\\x7f]{1,${part.length}}` : escape(part)).join("") + "$", "u");
const WORDS = /[\p{L}\p{N}\uFFFD]+(?:['’][\p{L}\p{N}\uFFFD]+)*/gu;
const COMMON = "é à às zé josé são não coração paixão você até pé fé só nós avó avô mãe irmão irmãos solidão canção violão sertão cidadão avião então será está já lá cá ninguém alguém também saudação ilusão traição decisão razão ação maçã manhã amanhã romântico música último única lágrimas mágoa água árvore céu véu chapéu troféu andré antônio joão luís maría césar márcio fábio cláudio flávio sérgio mário júlio júnior vinícius patrícia letícia fátima lúcia cássia ângela conceição sebastião simão estevão chitãozinho xororó milionário zezé tião paraná goiás brasília belém ceará".split(" ");

export function createRepair(cleanNames, texts = []) {
  const names = new Map(), words = new Map();
  const count = (map, key) => { if (key && /[^\x00-\x7f]/.test(key) && !isBroken(key)) map.set(key, (map.get(key) ?? 0) + 1); };
  for (const word of COMMON) words.set(word, 0.5);
  for (const name of cleanNames) { const value = lower(name); count(names, value); for (const word of value.match(WORDS) ?? []) count(words, word); }
  for (const text of texts) for (const word of lower(text).match(WORDS) ?? []) count(words, word);
  // Only one candidate, or one clearly more used than the others.
  const pick = (map, value) => {
    const test = pattern(value), found = [...map].filter(([key]) => test.test(key)).sort((a, b) => b[1] - a[1]);
    return found.length === 1 || found.length > 1 && found[0][1] >= found[1][1] * 4 ? found[0][0] : null;
  };
  /** The repaired name in lower case, or null. nearby: text about this same song, which decides first. */
  return (name, nearby = "") => {
    const value = lower(name);
    if (!isBroken(value)) return value;
    const whole = pick(names, value);
    if (whole) return whole;
    const own = new Map();
    for (const word of lower(nearby).match(WORDS) ?? []) count(own, word);
    let certain = true;
    const fixed = value.replace(WORDS, word => {
      if (!isBroken(word)) return word;
      // A word made only of the lost letter: "É o amor".
      const answer = pick(own, word) ?? (/^\uFFFD+$/.test(word) ? "é" : pick(words, word));
      if (!answer) certain = false;
      return answer ?? word;
    });
    return certain && !isBroken(fixed) ? fixed : null;
  };
}
/** Repairs the station's curiosities, texts and plays. Returns how many names were fixed and how many stayed. */
export async function repairStation(db, tenant, { matchKey }) {
  const lost = "%" + LOST + "%";
  const broken = await db`SELECT artist_key,title_key,curiosity,version FROM housemix_local_music_curiosities WHERE tenant_id=${tenant} AND (artist_key LIKE ${lost} OR title_key LIKE ${lost})`;
  const plays = await db`SELECT DISTINCT artista,musica FROM housemix_local_music_plays WHERE tenant_id=${tenant} AND (artista LIKE ${lost} OR musica LIKE ${lost})
    UNION SELECT DISTINCT artista,musica FROM housemix_local_music_legacy_plays WHERE tenant_id=${tenant} AND (artista LIKE ${lost} OR musica LIKE ${lost})`;
  if (!broken.length && !plays.length) return { fixed: 0, left: 0 };
  const known = await db`SELECT artista,musica FROM housemix_local_music_plays WHERE tenant_id=${tenant} UNION SELECT artista,musica FROM housemix_local_music_legacy_plays WHERE tenant_id=${tenant}
    UNION SELECT artist_key,title_key FROM housemix_local_music_curiosities WHERE tenant_id=${tenant}`;
  const texts = (await db`SELECT curiosity FROM housemix_local_music_curiosities WHERE tenant_id=${tenant}`).map(row => row.curiosity);
  const repair = createRepair(known.flatMap(row => [row.artista, row.musica]).filter(name => !isBroken(name)), texts);
  let fixed = 0, left = 0;
  for (const row of broken) {
    const a = repair(row.artist_key, row.curiosity), t = repair(row.title_key, row.curiosity);
    if (!a || !t || a.length > 500 || t.length > 500) { left++; continue; }
    await db.begin(async tx => {
      await tx`SELECT id FROM tenants WHERE id=${tenant} FOR UPDATE`;
      // The right name may already have its own text: that one stays.
      await tx`INSERT INTO housemix_local_music_curiosities(tenant_id,artist_key,title_key,curiosity,version) VALUES(${tenant},${a},${t},${row.curiosity},1) ON CONFLICT DO NOTHING`;
      const key = matchKey(a, t), old = matchKey(row.artist_key, row.title_key);
      if (key && key.length <= 1100) await tx`INSERT INTO housemix_local_music_texts(tenant_id,match_key,curiosity) VALUES(${tenant},${key},${row.curiosity}) ON CONFLICT DO NOTHING`;
      if (old && old !== key) await tx`DELETE FROM housemix_local_music_texts WHERE tenant_id=${tenant} AND match_key=${old}`;
      await tx`DELETE FROM housemix_local_music_curiosities WHERE tenant_id=${tenant} AND artist_key=${row.artist_key} AND title_key=${row.title_key}`;
    });
    fixed++;
  }
  for (const row of plays) {
    const a = repair(row.artista), t = repair(row.musica);
    if (!a || !t) { left++; continue; }
    // The way it was written: all in capitals, or only the first letters.
    const up = (value, was) => was === was.toLocaleUpperCase("pt-BR") ? value.toLocaleUpperCase("pt-BR") : value.replace(/(^|[\s(/&-])(\p{L})/gu, (_all, before, letter) => before + letter.toLocaleUpperCase("pt-BR"));
    await db`UPDATE housemix_local_music_plays SET artista=${up(a, row.artista)},musica=${up(t, row.musica)} WHERE tenant_id=${tenant} AND artista=${row.artista} AND musica=${row.musica}`;
    await db`UPDATE housemix_local_music_legacy_plays SET artista=${up(a, row.artista)},musica=${up(t, row.musica)} WHERE tenant_id=${tenant} AND artista=${row.artista} AND musica=${row.musica}`;
    fixed++;
  }
  return { fixed, left };
}
