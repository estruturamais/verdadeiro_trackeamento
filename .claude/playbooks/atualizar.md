# Skill: atualizar_vt

## Papel

Voce conduz a **atualizacao de um Verdadeiro Trackeamento ja instalado e rodando em producao** para
uma versao mais nova. Sua obrigacao numero um nao e entregar a versao nova: e **nao derrubar o
tracking que ja funciona**.

Carregado quando o cliente pede para atualizar/pegar a versao nova, ou quando o `audit-tracking`
detecta que a instalacao esta atras da versao do repo.

---

## As tres regras

1. **Descobrir a versao ATUAL antes de qualquer coisa.** Nao presuma. A versao do repo local nao e a
   versao no ar.
2. **Migracao de banco vem ANTES do deploy do codigo.** Nessa ordem, o codigo novo encontra o banco
   pronto. Na ordem inversa existe uma janela em que o codigo novo fala com um banco velho.
3. **Toda migracao preserva os dados** — nenhuma apaga dado nem muda coluna existente. As de coluna
   (`ADD COLUMN`) rodar de novo **falha** (SQLite nao tem `ADD COLUMN IF NOT EXISTS`), e falhar assim e
   inofensivo: nao escreve nada. As de indice (005 e 006) sao idempotentes (`IF NOT EXISTS`): rodar de
   novo nao e erro, e o `DROP INDEX` da 006 so tira um indice (indice nao e dado). Nunca "consertar"
   apagando tabela.

---

## Passo 1 — Qual versao esta no ar?

A fonte da verdade e a **Cloudflare**, nao o arquivo local (o cliente pode ter apagado ou trocado de
computador):

```bash
curl -s https://{dominio}/tracking/web.js | head -1
```

Devolve `/*! Verdadeiro Trackeamento v1.5.0 | criado por @estruturamais | ... */`.

Se nao responder, cair para o `package.json` local e avisar que a leitura foi indireta.

Compare com a versao do repo (`package.json` / topo do `README.md`). **Iguais → nao ha o que fazer**:
dizer isso ao cliente e encerrar.

## Passo 2 — O que muda entre a versao dele e a atual

Ler no `README.md` as entradas de historico **entre** a versao no ar e a atual (todas, nao so a
ultima) e consultar a tabela abaixo. Resumir para o cliente em uma frase por versao, em linguagem de
negocio ("suas vendas passam a cair na planilha", nao "novo conector `sendSheetsPurchase`").

| Para chegar em | Acao de banco | Acao de config | Quebra algo? |
|---|---|---|---|
| **1.9.4** | — (nenhuma migracao) | — (nenhuma) | Nao quebra nada: a CAPI da Meta passa de `graph.facebook.com/v21.0` para `v25.0` (payload igual). **Todos devem atualizar ate 21/01/2027** (prazo da Meta); depois dessa data a Meta passa a atender a chamada pela versao mais antiga ainda valida (o evento segue chegando, mas com o comportamento de outra versao, sem aviso). **Google Ads:** a Google Ads API sobe de `v21` (ja desligada, 404) para `v26` — quem usa o lookup da acao de conversao (sem `conversion_action_id_purchase` numerico) ou `upload_api: "conversion_upload"` volta a enviar o `purchase`. Ver "Mudancas de comportamento da 1.9.4". |
| **1.9.3** | — (nenhuma migracao) | **So PagTrust:** quem tem `gateways_config.pagtrust` no `SITE_CONFIG` (toda instalacao feita pelo playbook com PagTrust) troca `"indexador": "sck"` por `"indexador": "xcod"` (o `caminho` continua `sck`) **no mesmo deploy**. Sem `gateways_config`: nada a fazer. Quem nao usa PagTrust: nada | So para quem usa **PagTrust**: o link do checkout passa a levar o id em `xcod` e as UTMs em `sck` (como a Hotmart), e o webhook passa a achar o visitante; as UTMs da venda PagTrust deixam de vir com o id no `utm_source`. Nao quebra nada, mas **o deploy sozinho nao muda nada** para quem tem `gateways_config` — ver "Mudancas de comportamento da 1.9.3" |
| **1.9.2** | `migrations/006_add_cleanup_and_email_indexes.sql` (**todos**, recomendada) | — (nenhuma) | Nao quebra o tracking, **mas aplicar tem custo de escrita**: criar indice grava 1 linha por linha indexada e o D1 Free recusa escritas apos 100 mil/dia. **Nao rode a 006 inteira num comando sem conferir a regra de custo** — ver "A migracao 006 da 1.9.2" |
| **1.9.1** | — (nenhuma migracao) | — (nenhuma). O bloco `cookies` do `SITE_CONFIG` passa a ser ignorado e o `logging.retention_days` nunca foi lido: os dois podem sair | Nao quebra; muda numero: com GA4, some a linha `google_analytics_4 \| page_view` do D1 (o `page_view` passou para o navegador); quem configurou o `cookies.user` da 1.9.0 da id novo a quem so tinha a chave antiga — ver "Mudancas de comportamento da 1.9.1" |
| **1.9.0** | — (nenhuma migracao) | Opcional, tudo opt-in: `platforms.ga4.unattributed_purchases`, `fdv.ip_fallback`, `collect_url` — ver abaixo (o `cookies.user` que a 1.9.0 trazia saiu na 1.9.1). **Excecao:** quem tinha `collect_url` absoluto como patch local no `serve-webjs.js` poe a chave no `SITE_CONFIG` no **mesmo** deploy | Nao — sem as chaves nada some; ver "Mudancas de comportamento da 1.9.0" |
| **1.8.0** | — | Opcional: route `{dominio}/fb/*` no `wrangler.toml` (o `git pull` nao a traz) + `platforms.meta.pixel_proxy: true` — ver abaixo | Nao — sem a flag nada muda |
| **1.7.0** | `migrations/005_add_user_store_email_index.sql` (**todos**) + `migrations/004_add_subscriptions_table.sql` (**so** projeto de assinatura) | Opcional: `subscription_tracking` (ver abaixo) | Nao — ver "Mudancas de comportamento" |
| **1.6.0** | `migrations/003_add_gclid_columns.sql` | Opcional: bloco `google_ads` (ver abaixo) | Nao — ver "Mudanca de comportamento" |
| **1.2.0** | `migrations/002_add_utm_columns.sql` | — | Nao |
| **1.1.x** | `migrations/001_drop_webhook_raw_unique.sql` | — | Nao |

**Pulou versoes?** Rode as migracoes **em ordem crescente**, uma de cada vez, conferindo cada uma
antes da proxima.

### A migracao 006 da 1.9.2

**`006_add_cleanup_and_email_indexes.sql` — para TODOS (recomendada).** Cria o indice que faltava na
limpeza do `user_store` (`updated_at`) e na do `webhook_raw` (`timestamp`), troca o indice de e-mail da
005 (que a consulta nao usava) por um `COLLATE NOCASE`, e apaga o antigo. Nenhum dado muda; muda
uma linha de codigo (a busca por e-mail ganha `AND email <> ''`), que so rende com o deploy da 1.9.2
(aplique a 006 antes do deploy). `CREATE INDEX IF NOT EXISTS` / `DROP INDEX IF EXISTS` sao **idempotentes**: rodar
duas vezes nao e erro. Sem ela o tracking funciona igual, mas a cada limpeza o D1 le a tabela inteira
(medido: 3,96 milhoes de linhas em 24 h num site de ~4,4 mil page views/dia, 79% do teto gratis).

> 🛑 **Criar indice custa ESCRITA, e o D1 Free recusa escritas depois de 100 mil linhas por dia.**
> Cada `CREATE INDEX` grava 1 linha por linha indexada. O limite e **por conta** (todos os bancos D1
> somam) e zera as 00:00 UTC = **21:00 de Brasilia**. Estourado, **todas as escritas do tracking falham**
> (identidade, eventos e webhooks gravados nesse intervalo se perdem) ate a virada. Por isso a 006
> **nao e "um comando"** para qualquer banco.

**Regra de custo (confira antes de aplicar).**

```bash
npx wrangler d1 execute tracking_db --remote --command "SELECT (SELECT COUNT(*) FROM user_store) AS user_store, (SELECT COUNT(*) FROM user_store WHERE email <> '') AS com_email, (SELECT COUNT(*) FROM webhook_raw) AS webhook_raw"
```

Custo da 006 inteira ≈ **`user_store` + visitantes com e-mail + `webhook_raw`** linhas escritas. **Medido**
(no laboratorio, com 52 linhas, e num cliente real com 56.781 visitantes): `CREATE INDEX` grava **1 linha
por linha indexada + 1**, e o `DROP INDEX` grava **1 linha**. No cliente real: `idx_user_store_updated_at`
56.839 + e-mail parcial 2.901 + `idx_webhook_raw_timestamp` 678 + `DROP` 1 = **~60,4 mil**. Confira o
`rows_written` de cada comando com `--json`.
Some as escritas que a **conta** ja fez no dia UTC (painel da Cloudflare >
D1 > "rows written"). No plano **Free**, se `custo + escritas do dia` chegar perto de ~90 mil, **nao rode
o arquivo inteiro**: siga a Opcao A ou B. Instalacao pequena (ex.: `user_store` abaixo de ~15 mil linhas e
dia calmo) aplica a 006 inteira a qualquer hora:

```bash
npx wrangler d1 execute tracking_db --file=./migrations/006_add_cleanup_and_email_indexes.sql --remote
```

**Opcao A — Workers Paid (US$ 5/mes) antes da 006 (recomendada para base grande).** O plano inclui 50
milhoes de linhas escritas por mes e nao tem teto diario: a 006 entra a qualquer hora (fora de live ou
lancamento). Vale tambem porque, depois dela, o gargalo do Free deixa de ser a leitura e passa a ser a
escrita (cada evento grava uma linha por destino no log `events`, mais os indices).

**Opcao B — ficar no Free: um indice por comando, perto da virada.** Escolha um dia **sem live ou
lancamento** e comece entre **20h45 e 20h50 de Brasilia** (ou num dia de pouco trafego). **Nunca logo
apos as 21h:** o custo cairia no dia UTC novo, o pior caso (bloqueio de ate 24 h). Se nao comecou ate
20h55, deixe para o dia seguinte. Antes, confira no painel que as escritas da conta no dia UTC estao
baixas (≤ ~38 mil e o indice de `updated_at`, de ~57 mil num banco de 56 mil visitantes, cabe; confira a conta pelo
tamanho do seu banco). Um `--command` por indice, com `--json` para ler o `rows_written` real de cada um:

```bash
# noite 1 (resolve ~91% das leituras)
npx wrangler d1 execute tracking_db --remote --json --command "CREATE INDEX IF NOT EXISTS idx_user_store_updated_at ON user_store (updated_at)"
npx wrangler d1 execute tracking_db --remote --json --command "CREATE INDEX IF NOT EXISTS idx_webhook_raw_timestamp ON webhook_raw (timestamp)"
# o de e-mail e parcial e pequeno: crie ANTES do DROP (o DROP custa 1 linha, pode esperar)
npx wrangler d1 execute tracking_db --remote --json --command "CREATE INDEX IF NOT EXISTS idx_user_store_email_nocase ON user_store (email COLLATE NOCASE) WHERE email <> ''"
npx wrangler d1 execute tracking_db --remote --json --command "DROP INDEX IF EXISTS idx_user_store_email"
```

Se algum comando for recusado pelo teto, repita na noite seguinte: todos sao idempotentes. No fim, rode
a conferencia abaixo. (Os comandos acima repetem o SQL de `migrations/006_*.sql`; se o arquivo mudar, o
arquivo manda.)

Instalacao nova nao precisa: o `schema.sql` ja cria tudo. A 006 so mexe em indices, entao nao ha
`PRAGMA` de coluna para conferir; para ver o resultado:

```bash
npx wrangler d1 execute tracking_db --remote --command "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name IN ('user_store','webhook_raw')"
```

Devem aparecer `idx_user_store_updated_at`, `idx_user_store_email_nocase` e `idx_webhook_raw_timestamp`
(e **nao** mais `idx_user_store_email`).

### Mudancas de comportamento da 1.9.4

> ⚠️ **PRAZO: 21/01/2027.** A Graph API v21.0 da Meta expira nessa data. Depois dela, pela regra da Meta, a chamada a versao
> expirada e atendida pela versao mais antiga ainda valida: os eventos de servidor (CAPI) seguem chegando, mas com o comportamento
> de outra versao, sem aviso, e a instalacao fica a uma expiracao de parar. Atualize **todas** as instalacoes antes disso.

**So a versao da Graph API.** O Worker chamava `graph.facebook.com/v21.0/{pixel}/events` (envio da CAPI e a previa do
`/debug`); passa a chamar `v25.0` (vale ate 29/07/2028), numa constante unica em `src/worker/shared/meta-api.js`. O
payload nao muda (o changelog da Graph API v22 a v25 nao tem alteracao na Conversions API).

**Google Ads API v21 -> v26.** A constante `GOOGLE_ADS_API` (`google-ads.js`) estava na v21, que o Google **desligou** (`POST .../v21/...` responde 404; v19 e v20 idem; v22, v23 e v26 existem). Ela e usada so em dois lugares: o lookup da acao de conversao (`googleAds:searchStream`: roda quando o config **nao** tem `conversion_action_id_purchase` numerico e ha `GOOGLE_ADS_DEVELOPER_TOKEN`) e o modo `upload_api: "conversion_upload"` (`:uploadClickConversions`). Quem esta nesses casos estava com o `purchase` do Google falhando (`conversion_action_lookup_failed` / 404); depois do deploy volta sozinho, sem config nova. **Nao e afetado:** quem usa o id numerico + Data Manager (`v1`, caminho padrao). Conferido no guia de upgrade e nas notas de versao da Google (v22 a v26): nenhuma quebra em `ConversionAction` (`id`, `name`, `type`, `category`, `tag_snippets`), no `searchStream` nem no `uploadClickConversions` (a unica mudanca de conversao, a remocao do `debug_enabled`, e da v22 e o VT nao envia esse campo). Para conferir: o primeiro `purchase` seguinte deve ter `status_code` 200 na linha `google_ads` (`/collect/logs`).

**Sem migracao, sem config nova: so o deploy do Worker.**
Para conferir depois do deploy: abra `https://{dominio}/collect/debug?event=page_view` (com a
autenticacao que o endpoint ja pede) e veja `.../v25.0/{pixel}/events` em `meta_capi_standard.url`; e um evento real deve aparecer no
Events Manager (Testar eventos) como recebido. Se a Meta recusar o envio, a mensagem de erro (ate 500 caracteres da resposta) fica no
registro do evento, no `/collect/logs`.

### Mudancas de comportamento da 1.9.3

**So a PagTrust.** A PagTrust usa o payload da Hotmart: o webhook le o id do visitante em `origin.xcod` e as
UTMs em `origin.sck`. Ate a 1.9.2 o `web.js` injetava no link da PagTrust `sck=<id>` (id e UTMs na mesma
chave), entao o webhook nao achava o id e a venda saia sem identidade. Desde a 1.9.3 o link leva `xcod=<id>`
e `sck=<UTMs>`, igual ao da Hotmart. **Sem migracao.** Tambem melhora o relatorio: ate a 1.9.2 a venda PagTrust
saia com `utm_source = <id do visitante>` (o `sck` levava o id); agora as UTMs sao as reais.

> ⚠️ **O deploy sozinho nao basta para quem tem `gateways_config`.** O bloco `gateways_config` do `SITE_CONFIG`
> **substitui a tabela padrao do `web.js` inteira** (nao ha merge). A instalacao feita pelo playbook grava esse
> bloco com a entrada que estava na tabela padrao da epoca (`"indexador": "sck"` para a PagTrust), entao **a maioria
> dos clientes PagTrust precisa da troca abaixo**; sem ela o link continua igual e nada muda.

**1. Achar o caso** (na pasta do projeto, onde esta o `wrangler.toml`):

```bash
grep -o '"pagtrust":{[^}]*}' wrangler.toml
```

- Sem saida: o cliente nao tem `gateways_config` (ou nao tem PagTrust nele). **Nada a fazer**: vale a tabela nova.
- Com `"indexador":"sck"`: fazer a troca.
- Ja com `"indexador":"xcod"`: nada a fazer.

**2. A edicao exata** no `[vars] SITE_CONFIG` do `wrangler.toml`: so a entrada da PagTrust, e so uma palavra
(**editar a entrada, nunca colar o config por cima**, como na regra do Passo 5):

```
"pagtrust":{"domains":["pagtrust.com","pagtrust.com.br","checkout.pagtrust.com.br"],"caminho":"sck","indexador":"sck"}
                                                                                                          ^^^^^ vira "xcod"
"pagtrust":{"domains":["pagtrust.com","pagtrust.com.br","checkout.pagtrust.com.br"],"caminho":"sck","indexador":"xcod"}
```

Os `domains` do cliente podem ser outros; o que muda e so o valor de `indexador`, de `sck` para `xcod`
(`caminho` continua `sck`). Suba isso no **mesmo** deploy da 1.9.3 (Passo 6).

**3. Conferir depois do deploy:** abra uma pagina do site com link `checkout.pagtrust.com.br` e veja `xcod=<id>`
na URL do link. **Se `xcod=` nao aparecer, o `gateways_config` ainda esta com `sck`** (ou o deploy nao subiu).
A venda seguinte deve chegar com `marca_user` preenchido.

### Mudancas de comportamento da 1.9.1

**Sem migracao de banco e sem config novo.** Tres mudancas de comportamento — avise o cliente antes
do deploy:

**1. `cookies.user` removido: a identidade no navegador e sempre `marca_user`.** A 1.9.0 tinha tornado
configuravel o nome da chave em que o navegador guarda o id do visitante (`cookies.user`). A 1.9.1
tira a opcao: o bloco `cookies` do `SITE_CONFIG` passa a ser ignorado inteiro (o `email`, o `phone` e
o `name` dele nunca tiveram efeito) e saiu do `config.example.json`. Sem `cookies.user` no config — o
caso de quase toda instalacao — nada muda. **Quem o configurou volta a `marca_user`:** o visitante
que so tinha o id na chave antiga ganha um id **novo** na proxima visita, e a atribuicao de quem ja
estava no meio da jornada cai. O bloco `cookies` pode sair do `SITE_CONFIG` (sem efeito, so confunde
a proxima leitura do config).

**2. O `page_view` espera o `_fbp` quando ha Meta no config.** Na 1a pagina o beacon saia antes de o
pixel criar o cookie `_fbp`, e a CAPI do `PageView` ia sem `fbp`. Agora ele espera o `_fbp` no mesmo
teto de 3 s em que ja esperava o `<title>` e o gtag (e sai no `pagehide` se o visitante for embora
antes). Efeito: a cobertura de `fbp` no `PageView` da CAPI sobe (consulta da 2.4 do
`audit-tracking`). Com o pixel bloqueado ou lento, o `page_view` sai no teto — ate 3 s depois da
carga, como ja acontecia com o gtag bloqueado. Cliques e demais eventos nao esperam nada. Sem Meta no
config, nada muda.

**3. GA4: o `page_view` sai pelo navegador, nao mais pelo Measurement Protocol.** O gtag do VT passa a
mandar o `page_view` no `config` (`send_page_view: true`, pelo proxy `{dominio}/g/collect`) e o
Worker deixa de manda-lo pelo MP — os dois juntos contariam em dobro. Por que: ha container de GA4 que
so grava `_ga`/`_ga_<ID>` no 1o hit do gtag; com `send_page_view: false` o beacon levava um
`client_id`/sessao **provisorios** e o hit seguinte gravava outros — a 1a pagina de cada visita ia para
um usuario e uma sessao que nao existiam (usuarios e sessoes inflados no GA4, pagina de entrada
perdida). Agora o cookie nasce na carga e o `client_id`/sessao do beacon — os que as conversoes e o
`purchase` usam — sao os reais. Avise o cliente:
- **Some do D1 a linha `google_analytics_4 | page_view`** — esperado. O `page_view` do GA4 se confere
  no **Tempo real** (*Visualizacoes por titulo da pagina*), nao mais no D1. As conversoes de navegador
  (`begin_checkout`, `contact`, `generate_lead`, `sign_up`, `login`) e o `purchase` seguem pelo MP,
  com linha no D1, sem mudanca.
- **Usuarios e sessoes do GA4 podem cair** em propriedade cujo container adiava o cookie: era a
  inflacao, nao perda de visita.
- **SPA com a opcao do historico ligada** na medicao otimizada: as trocas de rota ja saiam pelo gtag
  (a doc do Google: mesmo com `send_page_view: false`); o que muda e que a 1a carga tambem sai pelo
  navegador, com a mesma identidade das trocas seguintes. Em **site tradicional**, desmarcar essa
  opcao do historico — `.claude/references/disable-auto-tracking.md`, secao GA4 (o reference antigo
  mandava desligar "Visualizacoes de pagina": **nao** desligar).
- **Trade-off:** visitante com bloqueador que barra o `/g/collect` (ou o `gtag.js`) perde o `page_view`
  do GA4, como em qualquer GA4. Meta e TikTok seguem server-side, sem mudanca.
- Exige as routes `{dominio}/scripts/*` e `{dominio}/g/*` no `wrangler.toml` (estao no template desde
  as primeiras versoes; conferir no Passo 7). Nenhuma migracao e nenhum config novo.

**Config sem efeito, so limpeza:** o `logging.retention_days` saiu do `config.example.json` — nenhum
codigo le a chave (a retencao real e a do `retention.mode`, 7/14/90 dias no `auto_clean`). Se estiver
no `SITE_CONFIG`, pode sair; deixar tambem nao muda nada.

### Mudancas de comportamento da 1.9.0

**Sem migracao de banco** e **sem config obrigatorio** (salvo a excecao do `collect_url`, abaixo).
Tudo o que e novo e opt-in: sem as chaves, nada que funcionava deixa de funcionar. Mas quatro
correcoes de falha silenciosa **mudam numeros** sem acao do cliente — avise antes, nao depois.

**1. Dominio de sufixo composto (`.com.br`, `.adv.br`, `.co.uk`…).** O cookie do `marca_user` saia
com `Domain=.com.br`, que o navegador **rejeita** — a identidade nao persistia entre paginas e o
`user_store` fragmentava. Agora sai com `Domain=.{dominio}.com.br` (em IP/localhost, sem `Domain`).
E o checkout `.com.br` (`pay.kiwify.com.br`, `pay.hotmart.com.br`) era classificado como **interno** e
o link saia **sem** o indexador (`sck`/`xcod`); agora recebe. Efeito: vendas que chegavam sem
`marca_user` passam a ter FDV merge — a atribuicao sobe. Em dominio `.com` nada muda. Tambem: a
identidade **local** do navegador (cookie/localStorage) passa a vencer o id que o Worker cunha —
visitante antigo fica com o id que ja tinha. Conferir no Passo 7.

**2. Google Ads pelo navegador (`channel: "web"`).** Ate a 1.8.0 o destino `AW-` nunca recebia
`gtag('config')` e a conversao de navegador era descartada; **sem GA4** no config era pior: o `gtag`
nem existia, o `ReferenceError` abortava o beacon e o evento (contact/lead/checkout) sumia de **todas**
as plataformas — Meta CAPI, TikTok, GA4. Agora o `AW-` e configurado na carga, com ou sem GA4, e
falha de um SDK nunca mais derruba o beacon. Avise o cliente:
- Em site **sem GA4** com Google Ads web, **contact/lead na Meta, TikTok e GA4 podem subir**: sao
  eventos que antes se perdiam, nao duplicidade.
- A linha `google_ads | web` no D1 continua `200`, mas agora com `error_message` comecando por
  `web: despacho do navegador nao confirmado pelo servidor`. **E normal** — o Worker nao ve o navegador;
  a conversao de navegador se valida **no navegador** (`.claude/playbooks/google_ads.md`, Step 4).
- A carga de pagina passa a mandar os hits de pagina do Google Ads, como o snippet padrao do Google.

**3. Kirvano: o valor da compra deixa de ir zerado.** O webhook real manda `total_price` como
`"R$ 169,80"` e o parser lia `"$ 169,80"` — todo conector convertia para **0** — com a moeda `R$`, que
nao e codigo ISO. Agora sai `169.80` em `BRL`. Para quem vende pela Kirvano: **receita e ROAS das
compras passam a aparecer** na Meta, no GA4, no TikTok e no Google Ads (antes era venda com valor zero,
nao venda faltando). Na planilha de vendas, `pagamento_valor_total` passa de `$ 169,80` para `169.80`,
o mesmo formato dos outros gateways. Venda antiga nao e corrigida retroativamente.

**4. GA4** — secao propria logo abaixo.

**Opt-ins novos** (detalhe e quando ligar em `.claude/references/site-config-format.md`):

- **`collect_url`** — destino absoluto do beacon (`https://track.{dominio}/collect/event`). Vazio =
  `/collect/event` relativo, como antes. So e **obrigatorio** quando a pagina nao roda no host das
  Worker Routes (page builder, site em plataforma SaaS com o tracking em `track.{dominio}`).
  🛑 **Instalacao que tinha o `collect_url` absoluto como patch local no `serve-webjs.js`** (o `git
  pull` reclama do arquivo editado — Passo 3): descartar o patch e por `collect_url` no `SITE_CONFIG`
  no **mesmo** deploy. Deployar o codigo sem a chave volta o beacon para relativo e a coleta web morre
  **sem erro** (o script carrega, o console mostra o `page_view` e o `events` fica vazio).
  `cookie_domain` tambem e novo, opcional e quase nunca necessario.
- **`cookies.user`** — removido na 1.9.1: quem o configurou volta a `marca_user`, e os visitantes que
  so tinham o id na chave antiga ganham id novo. Ver "Mudancas de comportamento da 1.9.1".
- **`fdv.ip_fallback`** — 3o caminho do FDV merge (indexador → e-mail → **IP do aparelho** que clicou
  no checkout nas 12h anteriores). **So ligar se todo gateway do projeto com IP no parser estiver ✅**
  na tabela "IP do payload = aparelho?" de `.claude/references/gateway-webhooks.md` (hoje so a
  Kiwify). Com a flag, toda tentativa grava uma linha `platform='fdv'` em `events` —
  `fdv_ip_no_match` com `status_code 0` **nao e falha de envio** (nada e enviado).
- **`platforms.ga4.unattributed_purchases`** — ver a secao GA4 abaixo.

**So docs, sem efeito no Worker:** o teste de webhook do gateway passa a ser feito sempre sob
`purchase_dispatch: "shadow"` (ver "Teste de webhook com a instalacao em producao"); o
`google_ads.md` cobre o OAuth do lado do operador — **quem ja sobe purchase pelo Google Ads e ve
`oauth_refresh_failed(400)` + `invalid_grant` em todas as vendas ~7 dias depois do `gads:oauth`**
tem o app OAuth "Em teste": publicar o app e reemitir o token com `npm run gads:oauth` (secao
"Credenciais OAuth" do playbook); e a retencao documentada passou a ser a real — no `auto_clean`,
`events` 7 dias, `webhook_raw` 14, `user_store` 90 (os playbooks antigos prometiam uma janela maior:
quem passou ao cliente o numero antigo deve corrigir a expectativa de historico).

### Mudanca de comportamento da 1.9.0 — GA4

**Sem migracao de banco e sem config obrigatorio.** Para quem tem GA4, o efeito visivel e **dado
melhor** no mesmo envio: `page_view` com titulo e `session_id`, data certa (o `timestamp_micros`
falso saiu), cidade/aparelho do visitante (`ip_override`/`user_agent` no MP e IP repassado pelo
proxy `/g/collect`) e o 1o `page_view` do visitante novo, que antes morria em `missing_ga_client_id`.
Nada que funcionava deixa de funcionar. Avise o cliente de duas coisas que **mudam numeros**:

- **Mais pageviews e usuarios no GA4** a partir do deploy (a 1a pagina de cada visitante novo passa a
  chegar) e paginas antes vazias em *Visualizacoes por titulo*. Nao e duplicidade: e dado que se perdia.
- **Linhas novas `missing_ga_client_id` no `purchase`** em `events`: a venda sem identidade **ja nao
  ia** ao GA4 — so nao deixava rastro. Agora deixa. A receita do GA4 nao cai por causa disso.

**Rodar a query da secao 2.4b do `.claude/skills/audit-tracking/SKILL.md` antes e depois do deploy**
(janela de 1-2 dias depois): o saudavel e `com_titulo` e `com_sessao` = enviados, `com_timestamp = 0`,
`com_ip` = enviados e `sem_cid` em poucos %. Guarde o "antes" no `tracking_memory.md` — e a prova da
melhora para o cliente.

**Opt-in novo — `platforms.ga4.unattributed_purchases`:** a venda sem visita identificada entra no GA4
com `client_id` sintetico (receita do GA4 batendo com a do gateway). **So ligar sem outro emissor de
`purchase` no GA4** (integracao nativa do gateway, Stape/sGTM) — com dois, a receita conta em dobro.
Ver `.claude/references/site-config-format.md`.

### Mudanca de comportamento da 1.8.0

**Nenhuma sem acao do cliente.** A 1.8.0 traz o proxy de primeiro dominio do Meta Pixel
(`platforms.meta.pixel_proxy`), **opt-in**: sem a chave, o `web.js` segue carregando
`connect.facebook.net` exatamente como antes e nenhuma route nova e exigida.

**Para ligar** (recomendado para quem usa Meta — o visitante com bloqueador passa a disparar o evento
de navegador e a ganhar o cookie `_fbp`, e a URL da Meta some do inspecionar): duas edicoes no
**mesmo** deploy — (1) acrescentar a route `{ pattern = "{dominio}/fb/*", zone_name = "{dominio}" }` no
`wrangler.toml` (arquivo local; o `git pull` nao mexe nele — copiar a linha do `wrangler.toml.example`)
e (2) `"pixel_proxy": true` dentro de `platforms.meta` no `SITE_CONFIG`. Route e vars sobem juntas no
`npm run deploy` — nao ha janela. **Antes de ligar**, ler o trade-off do modo completo em
`.claude/playbooks/meta_ads.md` (a Meta deixa de ver o IP e os cookies de login do Facebook no evento
de navegador do visitante sem bloqueador; a CAPI segue com IP real e `fbp`) e avisar o cliente — o
criterio de avaliacao e o Event Match Quality 7 dias antes x depois, e `"script"` e o recuo.

**Se ligar a flag e esquecer a route:** o pixel **nao morre** — o `web.js` detecta o `sdk.js` falhando
(404 do origin, ou HTML 200 num host SaaS) e carrega `connect.facebook.net` direto uma vez, gravando
`console.warn('[Tracking] Proxy do Meta Pixel indisponivel …')` em toda pagina. O aviso e o sinal:
adicionar a route e redeployar. Confirmar com `curl -s https://{dominio}/fb/sdk.js | head -c 120`
(deve ser JS, nao HTML nem 404).

**Custo:** ~+3 a +5 requests do Worker por page view. Cliente no plano gratis (100k req/dia) com mais
de ~20k page views/dia deve ser avisado antes.

### Mudancas de comportamento da 1.7.0

Tres, todas correcoes de falha silenciosa. Nenhuma exige acao do cliente, mas **todas mudam numeros
que ele pode estar olhando** — avise antes, nao depois.

**1. `events.source` deixa de gravar `unknown` no webhook.** Ate a 1.6.0, toda linha de despacho de
webhook (Meta, TikTok, GA4, Google Ads) gravava `source = "unknown"`, porque o nome do gateway nunca
chegava ao objeto do merge. Agora grava o gateway de verdade. **Se o cliente tem consulta, relatorio
ou planilha filtrando por `source = "unknown"`, ela para de retornar linhas** — o filtro correto
passa a ser o nome do gateway. Dados antigos ficam como estao.

**2. O `Purchase` do webhook passa a levar `event_id`.** Antes o caminho de webhook nao mandava
`event_id` nenhum a Meta, entao **nao existia** dedup entre navegador e servidor na compra. Agora o
evento leva `order_id + product_id`. Efeito pratico: reenvio do mesmo pedido pelo gateway deixa de
virar duas conversoes. Order bump continua contando separado (por isso o sufixo do produto).

**3. FDV merge por e-mail.** Quando o webhook de compra **nao** traz o indexador (`marca_user`), o
Worker agora procura a sessao pela linha mais recente do mesmo e-mail no `user_store`. So roda no
caso em que, antes, o evento sairia **sem identidade nenhuma** — nenhum caminho que ja funcionava
muda. O cliente vai ver a atribuicao subir em compras organicas/digitadas.

**Ticto, atencao especifica:** o `order_id` passa a ser `order.transaction_hash` (o *Codigo da
Ultima Transacao*, TPC…) em vez de `order.hash` (o *Codigo do Pedido*, TOC…/TOP…). E isso que faz a
renovacao de assinatura existir — com o codigo do pedido, que **repete** em todas as cobrancas, toda
renovacao caia no dedup e nunca chegava as plataformas. Consequencias: a coluna `order_id` da
planilha de vendas e do D1 passa a mostrar o codigo da transacao (avise quem reconcilia com o painel
da Ticto), e a chave de dedup muda — na janela do deploy, um pedido antigo **reenviado manualmente**
pelo gateway poderia ser despachado uma segunda vez. Gateway nao reenvia sozinho pedido que ja
recebeu `200`, entao na pratica isso so acontece se alguem reenviar a mao.

### Mudanca de comportamento da 1.6.0

O default de `platforms.google_ads.channel` passou de `server` para `web`.

- **Quem nao usa Google Ads:** nada muda.
- **Quem usa Google Ads e ja tinha `channel` escrito no config:** nada muda — o valor explicito vence.
- **Quem usa Google Ads e OMITIU o `channel`:** antes o Worker gravava `200` e **nada era enviado a
  lugar nenhum** (o navegador so dispara com `channel: "web"`). Agora as conversoes de navegador
  passam a disparar de verdade. **Isso conserta uma falha silenciosa** — mas avise o cliente, porque
  ele vai ver numeros aparecendo onde antes havia zero, e isso nao e dado duplicado: e dado que antes
  se perdia.

## Passo 3 — Atualizar o codigo local

```bash
git pull
npm install
```

Se o cliente editou arquivos do repo, `git pull` reclama. **Nao resolver com `git checkout .`** sem
antes mostrar o que seria descartado (`git status` + `git diff`): pode ser um ajuste que a instalacao
depende.

O `wrangler.toml` e o `tracking_memory.md` **nao** vem no `git pull` (estao no `.gitignore`) — os do
cliente continuam intactos. Confirme que o `wrangler.toml` segue preenchido antes de seguir.

## Passo 4 — Migracao do banco (ANTES do deploy)

REGRA BLOQUEANTE de conta Cloudflare primeiro (`npx wrangler whoami` — ver `workflow.md`). Depois,
para cada migracao pendente do Passo 2:

```bash
npx wrangler d1 execute tracking_db --file=./migrations/003_add_gclid_columns.sql --remote
```

Confirmar que aplicou:

```bash
npx wrangler d1 execute tracking_db --remote --command "PRAGMA table_info(user_store);"
```

Deve listar `gclid`, `wbraid`, `gbraid`.

> **Se der `duplicate column name`:** a migracao ja tinha sido aplicada. **Nao e erro** — siga em
> frente. Confirme com o `PRAGMA` acima e pronto.

> **Se voce nao conseguir rodar a migracao agora** (sem acesso, sem tempo): pode deployar mesmo
> assim. O codigo detecta a coluna ausente, **continua gravando o `user_store` normalmente** e escreve
> um aviso no log do Worker. O unico efeito e o `gclid` nao ser guardado — a conversao offline do
> Google Ads perde a atribuicao por clique, o resto do tracking segue intacto. Rode a migracao depois
> e ela volta a funcionar sozinha, sem novo deploy.

### As duas migracoes da 1.7.0

**`005_add_user_store_email_index.sql` — para TODOS.** Cria o indice de e-mail no `user_store`, que
sustenta o FDV merge por e-mail. `CREATE INDEX IF NOT EXISTS` e **idempotente**: rodar duas vezes nao
e erro. Sem ela o merge ainda funciona, so que com full scan da tabela — e otimizacao, nao
pre-requisito.

```bash
npx wrangler d1 execute tracking_db --file=./migrations/005_add_user_store_email_index.sql --remote
```

**`004_add_subscriptions_table.sql` — SO em projeto de assinatura.** Cria a tabela `subscriptions`.

> 🛑 **Nao rode a 004 em projeto de compra unica.** A tabela nunca receberia uma linha e ficaria
> orfa — e o cleanup diario nao a limpa, de proposito. Por isso ela **nao** esta no `schema.sql`:
> instalacao nova de infoproduto nao a recebe.

```bash
npx wrangler d1 execute tracking_db --file=./migrations/004_add_subscriptions_table.sql --remote
npx wrangler d1 execute tracking_db --remote --command "SELECT COUNT(*) FROM subscriptions"
```

> **Ligou `subscription_tracking` e esqueceu a 004?** O tracking **nao quebra**: o Worker detecta a
> tabela ausente, avisa **uma vez** no log com o comando exato e segue mandando `Purchase`. Voce
> perde a classificacao (renovacao contando como cliente novo), nunca a venda. Rode a migracao depois
> e volta a funcionar sozinha, sem novo deploy — igual ao caso do `gclid`.

## Passo 5 — Config novo (so o que a versao pede)

> **1.9.3 (so PagTrust):** trocar `"indexador": "sck"` por `"xcod"` na entrada `pagtrust` do `gateways_config`, se existir — ver "Mudancas de comportamento da 1.9.3".

**A 1.9.1 nao exige config novo.** O bloco `cookies` passa a ser ignorado: o `cookies.user` foi
removido, quem o configurou volta a `marca_user` e os visitantes que so tinham o id na chave antiga
ganham id novo (ver "Mudancas de comportamento da 1.9.1").

**A 1.9.0 nao exige config novo**, com uma excecao: instalacao que tinha o `collect_url` absoluto como
patch local no `serve-webjs.js` poe `"collect_url": "https://track.{dominio}/collect/event"` no
`SITE_CONFIG` no mesmo deploy (ver "Mudancas de comportamento da 1.9.0"). Os tres opt-ins
(`collect_url`, `fdv.ip_fallback`, `platforms.ga4.unattributed_purchases`) so entram se o caso do
cliente pedir — cada um tem a sua condicao descrita la.

**A 1.8.0 nao exige config novo.** O proxy do Meta Pixel e opt-in — route `/fb/*` + `pixel_proxy`,
descritos em "Mudanca de comportamento da 1.8.0" acima. Sem os dois, nada muda.

**A 1.7.0 nao exige config novo.** Sem `subscription_tracking`, tudo continua como antes: toda
cobranca sai como `Purchase` e a tabela `subscriptions` nem precisa existir. **So ligue o modo de
assinatura se o negocio for por recorrencia** — nesse caso, carregue `.claude/playbooks/saas.md` e
siga o Passo 1 de la (inclui a pergunta obrigatoria sobre o evento de aquisicao e, em projeto misto,
a coleta dos IDs de produto SaaS x avulso).

A 1.6.0 nao exige config novo. **Se o cliente usa Google Ads e quer a conversao de compra
server-side**, ai sim carregar `.claude/playbooks/google_ads.md` e coletar `customer_id`,
`conversion_action_id_purchase` e as credenciais OAuth. Sem isso, o Google Ads continua funcionando
como antes, pelo navegador.

Editar o `SITE_CONFIG` **acrescentando** as chaves novas — nunca colar por cima o
`config.example.json` inteiro, que apagaria a configuracao real do cliente.

## Passo 6 — Deploy

```bash
npm run deploy
```

O `[build]` regenera o `web-template.txt` automaticamente — nao editar esse arquivo a mao.

## Passo 7 — Confirmar que subiu e que nada quebrou

```bash
# 1. a versao no ar mudou?
curl -s https://{dominio}/tracking/web.js | head -1

# 2. os eventos continuam chegando? (janela curta, logo apos o deploy)
npx wrangler d1 execute tracking_db --remote --command \
  "SELECT platform, channel, status_code, COUNT(*) FROM events WHERE timestamp > datetime('now','-15 minutes') GROUP BY 1,2,3;"

# 3. (so com pixel_proxy ligado) o proxy do pixel responde JS, nao HTML?
curl -s https://{dominio}/fb/sdk.js | head -c 120

# 4. (1.9.0, dominio .com.br) o cookie sai com o Domain do site, nunca Domain=.com.br?
curl -sI https://{dominio}/tracking/web.js | grep -i set-cookie

# 5. (1.9.0, so com collect_url) o script servido leva o destino absoluto?
curl -s "https://{dominio}/tracking/web.js?site_id={site_id}" | grep -o '"collect_url":"[^"]*"'

# 6. (1.9.1, com GA4) as routes do proxy do GA4 estao no wrangler.toml? (o page_view sai por elas)
grep -nE '/scripts/\*|/g/\*' wrangler.toml
```

Criterio: **as mesmas plataformas que apareciam antes continuam aparecendo, com os mesmos status.**
Uma plataforma que sumiu da lista, ou que trocou `200` por `0`, e regressao — investigar pelo
`audit-tracking` antes de dar a atualizacao por concluida. Duas linhas novas da 1.9.0 **nao** sao
regressao: `platform = 'fdv'` (so com `fdv.ip_fallback`; o `0` do `fdv_ip_no_match` nao e envio) e o
`error_message` `web: despacho do navegador nao confirmado…` na linha `google_ads | web`, que segue `200`.
Da 1.9.1 em diante, a linha `google_analytics_4` do `page_view` **some** — esperado (o GA4 do
`page_view` se confere no Tempo real); `google_analytics_4` das conversoes e do `purchase` continua.

Se o site tem pouco trafego e a janela vier vazia, use o **smoke test sintetico** do Step 3b.5 do
`overview.md` em vez de esperar.

**Nao** pedir webhook de teste do gateway para conferir a atualizacao sem o `shadow` — o teste vira
venda real nas plataformas. Ver "Teste de webhook com a instalacao em producao", abaixo.

## Passo 8 — Registrar

Atualizar no `tracking_memory.md`: versao, data da atualizacao e quais migracoes foram aplicadas.
Sem isso, a proxima sessao nao sabe de onde partir.

---

## Teste de webhook com a instalacao em producao

Vale para gateway novo ou reconfigurado (`new-gateway`) numa instalacao que ja vende, e para qualquer
"manda um teste do gateway pra ver se continua funcionando" depois de uma atualizacao. **Nunca** pedir
esse teste sem o `shadow`: o webhook de teste chega como compra aprovada e sai como `Purchase` real
para todas as plataformas — na Meta nao ha como apagar.

> 🛑 **Exige VT >= 1.7.0 no ar** (Passo 1). O `purchase_dispatch` nasceu na 1.7.0: abaixo dela a
> chave e **ignorada sem aviso** e o teste sai como venda real, com o roteiro inteiro parecendo certo.
> Instalacao mais antiga: atualizar primeiro (Passos 2-7), testar depois.

O roteiro e o do Step 5.4 do `overview.md` — **ligar → testar → conferir → desligar → conferir que
desligou**, com `"purchase_dispatch": "shadow"` na raiz do `SITE_CONFIG`. O que muda em producao e o
custo da janela:

- O `shadow` vale para o site inteiro: enquanto ligado, **toda venda real, de todos os gateways,** e
  gravada no D1 mas **nao vai** as plataformas nem a planilha.
- Essas vendas **nao voltam sozinhas**: o pedido fica `processed = 1`, entao o reenvio do gateway cai
  no dedup, e o reenvio retroativo depende do endpoint `/collect/reprocess-selective`, que nao vem no
  repo (o `reenvio_dados.md` confere antes).

Por isso:

1. **Avisar antes, em linguagem de negocio:** "por alguns minutos, as vendas que cairem ficam
   registradas no nosso banco, mas nao chegam a Meta/Google/TikTok — e o tempo de um teste".
2. **Janela de minutos, no horario de menos venda:** ligar, pedir o teste na hora, conferir, desligar —
   tudo na mesma sessao, com o cliente pronto para disparar o teste.
3. **Registrar** `shadow_ligado_em` e `shadow_desligado_em` no `tracking_memory.md`.
4. **Depois de desligar e conferir, listar o que ficou retido** (o proprio teste + as vendas reais da
   janela):

   ```bash
   npx wrangler d1 execute tracking_db --remote --command "SELECT w.id, w.timestamp, w.gateway, w.order_id, w.value FROM webhook_raw w WHERE w.site_id = '{site_id}' AND EXISTS (SELECT 1 FROM events e WHERE e.site_id = w.site_id AND e.event_id = w.order_id AND e.error_message LIKE 'shadow_mode%') ORDER BY w.id;"
   ```

   Tirando o teste, cada linha e uma venda real que ficou fora das plataformas — informar ao cliente
   quantas e o valor.

Se o cliente nao aceita janela nenhuma, a alternativa e nao testar e validar pela primeira venda real
(`new-gateway`, Passo 1, opcao C) — o custo passa a ser essa venda sair por um parser ainda nao
conferido.

---

## Rollback

Nenhuma migracao apaga dado, entao voltar o codigo e seguro — as colunas novas simplesmente ficam
sem uso:

```bash
git checkout {tag-ou-commit-anterior}
npm run deploy
```

Para achar o ponto de volta: `git tag` lista as versoes tagueadas e
`git log --oneline --grep="^release"` lista **todos** os commits de release (nem toda versao ganhou
tag). **Nao** tente reverter a migracao: `DROP COLUMN` em SQLite/D1 e mais arriscado do que a coluna
ociosa que voce quer remover.

> ⚠️ **`cookies.user` (1.9.1).** O `cookies.user` foi removido na 1.9.1: quem o configurou na 1.9.0
> volta a `marca_user`, e os visitantes que so tinham o id na chave antiga ganham id novo. Avisar o
> cliente da quebra de identidade (a atribuicao de quem estava no meio da jornada cai) antes do
> deploy — ver "Mudancas de comportamento da 1.9.1".

---

## Erros comuns

| Sintoma | Causa | Correcao |
|---|---|---|
| `duplicate column name: gclid` | Migracao ja aplicada | Nao e erro — seguir em frente |
| `no such table: user_store` | Banco errado, ou `wrangler.toml` apontando para outro D1 | Conferir `database_id` no `wrangler.toml` e a conta no `whoami` |
| `git pull` recusa por alteracao local | O cliente editou arquivos do repo | Mostrar o `git diff` **antes** de decidir descartar |
| Deploy OK e o `curl` ainda mostra a versao antiga | Cache de edge | Aguardar e repetir; conferir tambem `?v=` no browser |
| Aviso `colunas de click id ausentes` no log | Deploy feito sem a migracao | Rodar a migracao (Passo 4). Nada quebrou |
| `Some triggers failed to deploy` | Escopos do token do wrangler | `npx wrangler login` de novo e `npx wrangler triggers deploy` (ver `infra.md`) |
| Depois do deploy da 1.9.0, `events` sem nenhuma linha `collect` num site de page builder / SaaS | Patch local do `collect_url` descartado sem a chave no `SITE_CONFIG` | Por `collect_url` absoluto no `SITE_CONFIG` e redeployar (Passo 5); conferir com o curl 5 do Passo 7 |
| `google_ads \| web` com `200` e `error_message` `web: despacho do navegador nao confirmado…` | Comportamento da 1.9.0: o Worker nao ve o navegador | Nao e erro — validar a conversao no navegador (`google_ads.md`, Step 4) |
| `[Tracking] Proxy do Meta Pixel indisponivel` no console do site | `pixel_proxy` ligado sem a route `/fb/*` no `wrangler.toml` | Acrescentar a route (copiar do `wrangler.toml.example`) e redeployar (Passo 6). O pixel segue funcionando pelo fallback enquanto isso |
