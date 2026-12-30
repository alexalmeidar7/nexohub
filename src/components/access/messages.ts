/** What stopped the entrance, in the words of the station. */
const KNOWN: [RegExp, string][] = [
  [/team_locked|access_many|local-login-locked|remote_many/, "Muitas tentativas com a senha errada. Aguarde 10 minutos e tente de novo."],
  [/access_typed|team_email/, "Confira o e-mail e digite a senha."],
  [/team_refused|local-login|invalid_credentials/, "O e-mail ou a senha não conferem. Confira na mensagem que você recebeu."],
  [/access_unknown/, "O e-mail ou a senha não conferem, ou o computador principal da rádio está desligado. Se a rádio já usa o House Mix, ligue o principal e tente de novo."],
  [/access_no_principal/, "Não encontrei o computador principal. Ele precisa estar ligado, com o House Mix aberto e na mesma rede deste."],
  [/access_offline/, "O primeiro acesso da rádio precisa de internet, só desta vez. Confira a conexão e tente de novo."],
  [/access_taken/, "Outro computador acabou de virar o principal desta rádio. Volte e entre de novo para usar este como secundário."],
  [/team_old_principal/, "O computador principal está com uma versão anterior do House Mix. Atualize o principal e tente de novo."],
  [/team_station_not_ready/, "O computador principal ainda está carregando os dados da rádio. Tente de novo em alguns minutos."],
  [/team_station_unproved/, "Outro aparelho respondeu no lugar do principal. Confira a rede da rádio e tente de novo."],
  [/secondary-unreachable/, "Não encontrei o computador principal. Confira se ele está ligado, com o House Mix aberto e na mesma rede."],
  [/secondary-revoked|invalid_device_credentials/, "Este computador foi removido no principal. Ligue de novo com o e-mail e a senha."],
  [/space/, "Não há espaço livre suficiente nesse disco. Escolha outro."],
  [/package-existing/, "Este computador já tem os dados de uma rádio. Nada foi alterado. Chame a Nexo antes de continuar."],
  [/existing|partial/, "Há uma instalação anterior do House Mix neste computador. Nada foi apagado. Chame a Nexo para conferir."],
  [/runtime|database|worker/, "O banco deste computador não respondeu. Nada foi apagado. Reinicie o computador e tente de novo."],
];
export const accessProblem = (reason: unknown) => { const text = String((reason as Error)?.message ?? reason); return KNOWN.find(([pattern]) => pattern.test(text))?.[1] ?? "Não consegui continuar. Tente de novo."; };
