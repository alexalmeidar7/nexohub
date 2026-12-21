# Cobertura do banco local no HMD (modo espaço local)

Base: `release/hmd-1.0.107` (589847e85, v1.0.109). Complementa `docs/HMD_SUPABASE_INVENTARIO.md`.

## Como o HMD fica local hoje

- **Modo espaço local** (`housemix://desktop/?app=local-workspace`): o cliente Supabase recebe `rejectCloudRequest`, ou seja, nenhuma chamada à nuvem sai (`src/integrations/supabase/client.ts`, `localBoundary.ts`). As telas leem e gravam pela API local (`desktop/local-program-api.cjs` → `infra/offline-first/api`), com eventos locais no lugar do Realtime e mídias servidas como `/v1/programs/media/<sha256>`.
- **Importar do Supabase** (`src/components/StationActivation.tsx` → `infra/offline-first/api/activate-station.mjs`): copia uma vez a emissora do titular (programação, apresentadores, roteiros, agenda, comercial, interatividade, histórico de música e mídias) e confere cada arquivo por SHA-256. No build oficial (`hmd-r5`) o passo 2, "Importar dados da emissora", está disponível. O passo 3, "Ativar Plano A", está desligado por `desktop/plan-a-activation-lock.cjs` (`PLAN_A_ACTIVATION_ENABLED=false`, PR #395).
- **Entrada no modo local:** só depois da ativação, ao abrir o HMD, escolhendo "Plano A local".

## Módulos já no banco local

| Módulo | Aba local | Migration |
|---|---|---|
| Programas | Programas | 004, 005 |
| Apresentadores | Apresentadores | 020 |
| Música no ar e banco de música | Música no Ar | 007–010 |
| Roteiro | Roteiros | 012 |
| Agenda | Agenda | 023 |
| Comercial: clientes, logos, citações, promoções | Clientes, Logos, Citações, Promoções | 013, 021 |
| ADS | Campanhas ADS | 018, 019 |
| Blitz | Blitz | 021, 022 |
| Enquetes, batalhas, quiz | Enquetes, Batalha Musical, Quiz, Interatividade | 014, 017, 028–031 |
| Cenários e broadcast | Broadcast, Cenários por imagens, Cenários Web | 025, 026 |
| Teleprompter | Teleprompter | 027 |
| Tela de promoções | Tela de Promoções | 024 |
| XMLs do vMix | geral, enquete, batalha, quiz, tclock-shows, vmix-live, logos, broadcast, cenários | API local (#399, #400) |

## Módulos sem equivalente local (próximas PRs, nesta ordem)

1. Sorteios
2. Testemunhais
3. Ticker
4. vMix: botões, conexões e mapeamento
5. Configurações (`user_settings`, `empresa_config`)
6. Redes sociais
7. Site e Link Bio
8. Chat do player e audiência
9. Relatórios (fora ADS)

Cada um precisa de migration aditiva, rota na API local, importação na ativação, a tela no modo espaço local e teste de isolamento por emissora.

## Pendências para a Interativa operar 100% local

- Rodar "Importar dados da emissora" na Interativa e conferir as contagens.
- Decidir se o passo 3 ("Ativar Plano A") é liberado. Isso é uma mudança revisada na trava da PR #395.
- Teste com `*.supabase.co` bloqueado no aparelho.
