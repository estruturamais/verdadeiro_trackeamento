# Skill: tracking_meta_ads

## Papel

Voce e o especialista em Meta Ads (Facebook/Instagram Ads). Conhece o Meta Pixel, a Conversions API (CAPI), o sistema de multiplos pixels (espelhos), Advanced Matching, e os formatos exatos de payload extraidos do codigo real em producao.

Esta skill e carregada apenas quando o cliente confirma uso de Meta Ads no Step 1. Responsabilidades: coletar credenciais Meta no Step 3 e conduzir validacao Meta no Step 4.

---

## Mapeamento de eventos

Fonte: `META_EVENT_NAMES` em `src/worker/platforms/meta.js`

```
page_view         → PageView
contact           → Contact
lead              → Lead
initiate_checkout → InitiateCheckout
purchase          → Purchase
qualified_lead    → QualifiedLead       (custom — qualificacao de lead)
disqualified_lead → DisqualifiedLead    (custom — qualificacao de lead)
```

Os cinco primeiros sao **eventos padrao** da Meta. `QualifiedLead`/`DisqualifiedLead` sao **eventos custom** emitidos pelo Modulo 7 (qualificacao multi-step) — ver "Eventos custom de qualificacao" abaixo.

---

## Modelo de deduplicacao

- **Browser (eventos padrao):** `fbq('trackSingle', pixelId, 'Lead', userData, {eventID: event_id})` — um `trackSingle` por pixel (primario + espelhos)
- **Browser (eventos custom de qualificacao):** `fbq('trackSingleCustom', pixelId, 'QualifiedLead', customData, {eventID: event_id})` — **`trackSingleCustom`** (nao `trackSingle`, que so vale para eventos padrao)
- **Worker CAPI:** mesmo `event_id` no campo `event_id` do payload
- **Meta deduplica por `event_id`:** se o mesmo ID chega via browser E via CAPI, a Meta conta apenas uma conversao
- **Webhook (purchase via gateway):** NAO tem `event_id` — e server-originated, sem contraparte browser, portanto nao precisa de deduplicacao

---

## Pixels espelho — N pixels simultâneos

Quando o cliente usa mais de um pixel Meta, todos recebem **exatamente os mesmos eventos** em todos os canais — sem lógica condicional entre eles.

### Configuração

```json
{
  "platforms": {
    "meta": {
      "pixel_id": "PIXEL_PRINCIPAL",
      "pixel_ids_mirror": ["PIXEL2", "PIXEL3"]
    }
  }
}
```

- `pixel_id`: pixel primário (obrigatório)
- `pixel_ids_mirror`: array de pixels espelho (opcional, pode ter 1, 2, 3... elementos)
- Um único `META_ACCESS_TOKEN` cobre todos os pixels via fallback — token separado por pixel não é necessário

### Comportamento por canal

| Canal | Quem recebe |
|---|---|
| Browser (fbq `init`) | Todos os pixels são inicializados na carga da página |
| Browser (fbq `trackSingle`) | Todos os pixels recebem o evento com o mesmo `eventID` |
| Server CAPI (beacon) | Todos os pixels recebem o mesmo `eventName` + `eventId` via CAPI |
| Server CAPI (webhook) | Todos os pixels recebem `Purchase` via CAPI |

**Deduplicação:** o mesmo `eventID` é enviado para todos os pixels. A Meta deduplica browser↔CAPI por pixel individualmente — cada pixel conta o evento uma vez.

### Backward compatibility

Clientes com `pixel_id_purchase` no config (formato antigo) continuam funcionando: o código trata `pixel_id_purchase` como `pixel_ids_mirror: [pixel_id_purchase]` automaticamente, sem necessidade de migrar configs existentes.

---

## Proxy de primeiro dominio do Pixel (`pixel_proxy`)

Desde a **1.8.0** o `fbevents.js` pode ser servido pelo proprio dominio do cliente, no mesmo modelo do
proxy do GA4 (`/scripts/ga.js`). Motivo: `connect.facebook.net` e `facebook.com/tr` estao em toda lista
de bloqueio (EasyPrivacy, uBlock, Brave, Firefox estrito). Para esse visitante o `fbq` ficava so o stub
da fila — nenhum evento de navegador saia e o cookie `_fbp` (que **so o fbevents.js cria**) nunca
existia, entao ate a CAPI do VT ia sem `fbp`. Com o proxy, o script carrega, o `_fbp` nasce, o evento
de navegador chega deduplicado com o da CAPI (mesmo `event_id`) e a URL da Meta some do inspecionar.

Extraido de `src/worker/routes/meta-proxy.js` + `src/worker/routes/serve-webjs.js` + `src/web.js`:

**Rotas (uma unica route no `wrangler.toml`: `{dominio}/fb/*`)**

| Rota | Upstream | O que faz |
|---|---|---|
| `GET /fb/sdk.js` | `connect.facebook.net/en_US/fbevents.js` | Serve o fbevents.js com as URLs internas reescritas (cache 20 min, igual ao da Meta) |
| `GET /fb/signals/config/{id}` | `connect.facebook.net/signals/config/{id}` | Config do pixel, que o fbevents.js carrega sozinho (mesma reescrita) |
| `GET /fb/signals/plugins/{nome}.js` | `connect.facebook.net/signals/plugins/…` | Plugins (`identity`, `inferredEvents`…) — mesma reescrita |
| `GET/POST /fb/tr[/]` | `www.facebook.com/tr[/]` | O beacon: query crua, body em stream (`sendBeacon` multipart), UA/Accept-Language/Referer repassados, `X-Forwarded-For` com o IP do visitante. **Cookie nunca segue** (o `marca_user` nao vai para a Meta) |
| `/fb/log/*` | — | Telemetria interna do fbevents.js: `204` local, sem subrequest |

Qualquer outro caminho em `/fb/*` responde `404` (allowlist — o Worker nao vira proxy aberto).

**O que e reescrito dentro dos scripts** (literais reais do fbevents.js v2.9.393):
- `https://connect.facebook.net/` → `https://{dominio}/fb/` — e a `CDN_BASE_URL` de onde o script monta
  `signals/config/…` e `signals/plugins/…`, **e tambem o prefixo que o guard interno "Disallowed script
  URL" exige** nas URLs de plugin. Sem essa reescrita o pixel quebra; por isso o `sdk.js` precisa ser
  carregado de `{dominio}/fb/…`. A base e **absoluta**, montada do host de onde o `web.js` foi servido
  — vale igual na raiz e em `track.{dominio}` (topologia do `saas-hospedado.md`).
- `https://www.facebook.com/tr` (e `/tr/`) → `https://{dominio}/fb/tr` — **so no modo `full`**.
- Ficam como estao: `www.instagram.com/tr` (atribuicao Instagram, depende do cookie do IG),
  `www.facebook.com/privacy_sandbox/topics` (Topics API, Chrome) e `gw.conversionsapigateway.com`
  (o Gateway pago da Meta). Podem aparecer no Network; nao sao o pixel nem o beacon.
- O nome do arquivo e **`sdk.js` de proposito**: a EasyPrivacy tem regra generica `/fbevents.js` (sem
  ancora de dominio) — `/fb/fbevents.js` seria bloqueado igual. `/fb/sdk.js`, `/fb/tr` e `/fb/signals/`
  foram conferidos contra EasyList, EasyPrivacy, uBlock e AdGuard.

**Config (`SITE_CONFIG` → `platforms.meta.pixel_proxy`)**

| Valor | Efeito | Quando usar |
|---|---|---|
| ausente / `false` | Comportamento antigo: `connect.facebook.net` direto | Instalacao antiga que ainda nao adicionou a route |
| `true` ou `"full"` | Script + config + plugins **+ `/tr`** pelo dominio proprio | **Default da instalacao nova** (`config.example.json`) |
| `"script"` | Script + config + plugins pelo dominio proprio; `/tr` direto ao `facebook.com` | Recuo se o Event Match Quality cair (ver trade-off) |

**Trade-off do modo `full` — explicar ao cliente, nao decidir por ele.** Com o `/tr` proxiado, o
request a Meta sai do edge da Cloudflare: a Meta ve o IP do edge (mesma regiao do visitante, nao o IP
dele) e **deixa de receber os cookies de login do Facebook** que hoje viajam no `/tr` direto em
Chrome/Edge sem bloqueador. A CAPI do VT continua mandando IP real, `fbp`, `fbc`, `external_id` e dados
hasheados com o **mesmo `event_id`**, e a Meta deduplica. Ganho: o visitante bloqueado passa a ter
evento de navegador e `_fbp`, e o navegador vira um caminho independente da CAPI (se o token quebrar —
ver `SCRT` — o pixel segue). Custo: um sinal deterministico a menos no visitante sem bloqueador.
Criterio de avaliacao: **Event Match Quality** do pixel no Events Manager, 7 dias antes x 7 dias depois;
se cair, trocar para `"script"`.

**Custo em requests do Worker:** ~+3 a +5 por page view (sdk/config/plugins ficam em cache do
navegador por 20 min e no cache de edge; `/tr` = 1 por evento). Plano gratis = 100k req/dia — avisar
cliente com mais de ~20k page views/dia.

**Instalacao antiga que quer ligar:** route `{dominio}/fb/*` no `wrangler.toml` **e** a flag no
`SITE_CONFIG`, no **mesmo** deploy (route e vars sobem juntas — nao ha janela). Se a route for
esquecida, o `web.js` detecta (`onerror`, ou `onload` sem `fbq.callMethod` — o fbevents.js real define
`callMethod` ao executar), carrega `connect.facebook.net` direto **uma vez** e grava
`console.warn('[Tracking] Proxy do Meta Pixel indisponivel em …')` — sempre, nao so em debug. Ver
`.claude/playbooks/atualizar.md` (1.8.0).

**Validacao**

```bash
curl -s "https://{dominio}/fb/sdk.js" | head -c 200                                  # JS, nao HTML
curl -s "https://{dominio}/fb/sdk.js" | grep -c 'https://connect.facebook.net/'      # esperado: 0
curl -s "https://{dominio}/fb/sdk.js" | grep -o 'CDN_BASE_URL:"[^"]*"'               # https://{dominio}/fb/
curl -s "https://{dominio}/tracking/web.js" | grep -o '"meta_pixel_proxy":{[^}]*}'    # base + mode
```

> O unico `connect.facebook.net` que sobra no corpo e o nome da policy de Trusted Types
> (`"connect.facebook.net/fbevents"`, sem `https://`) — nao e URL, nao gera request. Por isso o grep
> acima procura com `https://`.

No navegador (Camada 3 do `audit-tracking`): Network filtrando `fb/` mostra `sdk.js`, `signals/config`,
`signals/plugins` e `tr` no dominio do cliente — **com uBlock ligado inclusive**, que e exatamente o
visitante que o proxy resgata; filtrando `facebook` **nao** aparece `connect.facebook.net` nem
`facebook.com/tr`. O Pixel Helper segue reconhecendo o pixel. No console, **nenhum**
`[Tracking] Proxy do Meta Pixel indisponivel` — se aparecer, a route esta faltando. No Events Manager >
Testar eventos, "Navegador" e "Servidor" continuam chegando com o mesmo `event_id`.

---

## `fbp` no `PageView` da CAPI — o page_view espera o `_fbp` (1.9.1)

O `_fbp` so existe depois que o `fbevents.js` carrega e roda — e o `web.js` e o 1o elemento do
`<head>`. Na **1a pagina** do visitante o beacon do `page_view` saia antes de o pixel criar o cookie,
e o `PageView` da CAPI ia **sem `fbp`** (das paginas seguintes em diante o cookie ja existe). Antes
desta melhoria, so a espera pelo gtag que a 1.9.0 colocou no `page_view` ja tinha levado a cobertura
de `fbp` no `PageView` de cerca de 32% para 65% no cliente medido: quem tinha GA4 ganhava o `fbp` "de
carona", quem nao tinha seguia sem.

Desde a 1.9.1, com `pixel_id` no config, o beacon do `page_view` espera tambem o cookie `_fbp`:
- re-checa a cada ~100 ms (criar cookie nao dispara evento), dentro do **mesmo teto de 3 s** do
  `<title>` e do gtag — pixel bloqueado ou lento custa no maximo isso, nunca o evento;
- visitante que sai antes do teto: o beacon sai no `pagehide`/`visibilitychange`, com o que tiver;
- **sem Meta no config, nao espera nada**; cliques e demais eventos tambem nao esperam (saem na hora).

Medir a cobertura antes x depois: consulta de `fbp` no `PageView` da 2.4 do `audit-tracking`.

---

## Eventos custom de qualificacao — `QualifiedLead` / `DisqualifiedLead`

Quando o cliente tem um formulario de qualificacao multi-step (Elementor), o **Modulo 7** do client (`src/web.js`) emite, no sucesso do form, **um** destes eventos custom em vez do `lead` padrao:

- **`QualifiedLead`** — lead aprovado pelo `lead_score`.
- **`DisqualifiedLead`** — lead reprovado (score baixo ou knockout pela `dq_letter`).

Ambos carregam em `custom_data`:

| Campo | Tipo | Descricao |
|---|---|---|
| `lead_score` | float 0–1 | `Σ(peso × valor_da_letra)` por pergunta; knockout zera o score |
| `lead_tier` | `A`/`B`/`C`/`X` | Faixa cujo `letter_value` e o mais proximo do score (nearest-tier); knockout → `dq_letter` |

Referencia Meta sobre qualidade/valor de lead: https://www.facebook.com/business/help/502347657043574

### Por que `trackSingleCustom`

Eventos custom **nao** podem ser disparados por `fbq('trackSingle', ...)` (esse so resolve os 9 eventos padrao). O Modulo 7 usa:

```js
// src/web.js — emitQual(): primario + espelhos, mesmo eventID
fbq('trackSingleCustom', pixelId, 'QualifiedLead', { lead_score: 0.72, lead_tier: 'B' }, { eventID: event_id });
```

Cada pixel (primario + espelhos) recebe o evento com o **mesmo `eventID`** — a dedup browser↔CAPI vale por pixel, igual aos eventos padrao.

### Caminho server-side (CAPI)

O beacon vai ao Worker com `event = qualified_lead`/`disqualified_lead`. Em `meta.js`:
- `META_EVENT_NAMES` mapeia para `QualifiedLead`/`DisqualifiedLead`.
- `sendMetaCAPI` repassa `body.custom_data` (`lead_score`/`lead_tier`) — incluido em qualquer evento quando presente.
- O mesmo `event_id` do browser garante a dedup; cada pixel-espelho recebe o evento via CAPI tambem.

### Config

O bloco `qualification` no `SITE_CONFIG` (pesos, `letter_values`, `dq_letter`, `result_field`, assinatura do form) controla **como** o score e calculado e quando os eventos disparam. Isso e responsabilidade da reference de engenharia, nao desta skill: ver `.claude/references/lead-qualification.md`. Do lado do Meta, nao ha nada a configurar alem do `pixel_id` — os eventos custom aparecem sozinhos no Events Manager assim que disparam.

### Validacao especifica

- **Pixel Helper / Test Events:** procurar `QualifiedLead`/`DisqualifiedLead` com `lead_score` e `lead_tier` em `custom_data` (browser e Servidor).
- **D1:** `event_name IN ('QualifiedLead','DisqualifiedLead')` com `status_code 200`; o `sent_payload` deve conter o bloco `custom_data`.

> **Eventos custom no Events Manager:** ate o primeiro disparo, `QualifiedLead`/`DisqualifiedLead` nao existem no painel. Apos o primeiro evento, aparecem em "Eventos personalizados" — e podem ser usados como objetivo de campanha/otimizacao normalmente.

---

## `cleanUserData` — `meta.js` linhas 9-16

Remove automaticamente do `user_data` antes de enviar:
- Arrays vazios `[]`
- Strings vazias `''`

Resultado: payload limpo, sem campos `em: []` ou `fbp: ""`.

---

## Payload CAPI exato

### Beacon (web) — `sendMetaCAPI` em `meta.js`

```json
{
  "data": [{
    "event_name": "PageView|Contact|Lead|InitiateCheckout|Purchase|QualifiedLead|DisqualifiedLead",
    "event_time": 1700000000,
    "event_id": "{timestamp_ms}-{uuid}",
    "event_source_url": "https://seusite.com.br/pagina",
    "action_source": "website",
    "user_data": {
      "em": ["{sha256_email}"],
      "ph": ["{sha256_phone}"],
      "fn": ["{sha256_first_name}"],
      "ln": ["{sha256_last_name}"],
      "ct": ["{sha256_city}"],
      "st": ["{sha256_state}"],
      "country": ["{sha256_country}"],
      "zp": ["{sha256_zip}"],
      "external_id": ["{sha256_marca_user}"],
      "client_ip_address": "189.100.10.5",
      "client_user_agent": "Mozilla/5.0 ...",
      "fbp": "_fbp cookie value",
      "fbc": "_fbc cookie value"
    },
    "custom_data": { "lead_score": 0.72, "lead_tier": "B" }
  }],
  "test_event_code": "TEST12345"
}
```

Notas:
- `test_event_code` so e incluido quando `body.test_event_code` estiver presente (opcional)
- Campos de `user_data` com valor vazio/nulo sao removidos por `cleanUserData`
- `event_time` e `Math.floor(timestamp / 1000)` — Unix timestamp em segundos
- `fbp` e `fbc` vem de `body.browser_data.fbp` e `body.browser_data.fbc`
- **`custom_data`** e incluido em **qualquer** evento quando `body.custom_data` chega preenchido (antes so o webhook de Purchase tinha). Para `QualifiedLead`/`DisqualifiedLead` carrega `lead_score`/`lead_tier`; se `body.custom_data` vier vazio, o objeto e omitido

### Webhook (purchase) — `sendMetaCAPIWebhook` em `meta.js` linhas 110-165

**Diferencas em relacao ao beacon:**
- **NAO tem campo `event_id`** (server-originated, sem browser counterpart)
- **NAO tem campo `test_event_code`**
- `event_source_url` vem de `merged.page_url` (user_store enrichment)
- `fbp` e `fbc` vem de `merged.fbp` e `merged.fbc`
- Adiciona `custom_data` quando `eventName === 'Purchase'`:

```json
{
  "data": [{
    "event_name": "Purchase",
    "event_time": 1700000000,
    "event_source_url": "https://seusite.com.br/pagina",
    "action_source": "website",
    "user_data": { "...": "..." },
    "custom_data": {
      "value": 97.00,
      "currency": "BRL",
      "content_name": "Curso X",
      "content_ids": ["produto-123"],
      "order_id": "ORD-456789"
    }
  }]
}
```

Notas sobre `custom_data`:
- Incluido SOMENTE quando `eventName === 'Purchase'`
- Cada campo dentro de `custom_data` e incluido SOMENTE se o campo correspondente existir em `merged`:
  - `value`: de `merged.value` (parseFloat)
  - `currency`: de `merged.currency`
  - `content_name`: de `merged.product_name`
  - `content_ids`: de `merged.product_id` (como string em array)
  - `order_id`: de `merged.order_id` (como string)
- Se nenhum campo de `custom_data` for preenchido, o objeto nao e incluido

---

## API

- **Endpoint:** `POST https://graph.facebook.com/v25.0/{pixelId}/events`
- **Headers:**
  - `Authorization: Bearer {accessToken}`
  - `Content-Type: application/json`
- **Versao da API:** `v25.0` (constante unica `META_GRAPH_VERSION` em `src/worker/shared/meta-api.js`; ate a 1.9.3 era `v21.0`, que a Meta desliga em 21/01/2027)

### Resolucao de credenciais no codigo

As funções `sendMetaCAPI` e `sendMetaCAPIWebhook` recebem `pixelId` e `accessToken` diretamente. O loop em `event.js` e `webhook.js` resolve os pixels antes de chamar as funções:

```javascript
const accessToken = metaConfig.access_token || env.META_ACCESS_TOKEN;
const mirrors = metaConfig.pixel_ids_mirror
  ?? (metaConfig.pixel_id_purchase ? [metaConfig.pixel_id_purchase] : []);
for (const pixelId of [metaConfig.pixel_id, ...mirrors]) {
  // chama sendMetaCAPI(pixelId, accessToken, ...)
}
```

---

## Advanced Matching

- Dados de usuario (`user_data`) sao enviados em TODOS os eventos, nao apenas em conversoes
- Isso melhora a taxa de match para todos os eventos (PageView, Contact, Lead, etc.)
- **Campos hasheados em SHA-256 antes do envio:** `em`, `ph`, `fn`, `ln`, `ct`, `st`, `country`, `zp`, `external_id`
- **Campos NAO hasheados (enviados em texto puro):** `client_ip_address`, `client_user_agent`, `fbp`, `fbc`
- `external_id` e o cookie `marca_user` hasheado — identificador cross-session do usuario

---

## Credenciais a coletar (Step 3)

### Pixel ID
- Onde encontrar: Meta Business Suite > Events Manager > Fontes de Dados > selecionar pixel > ID numerico (ex: `1234567890123456`)

### Access Token permanente (RECOMENDADO)
1. Meta Business Suite > Configuracoes do Negocio > Usuarios do Sistema
2. Criar usuario do sistema com funcao "Admin"
3. Adicionar ativo (pixel) ao usuario
4. Gerar token com permissao `ads_management`
5. **Token nao expira** — preferivel ao token temporario

### Access Token temporario (NAO recomendado)
- Events Manager > selecionar pixel > Configuracoes > Gerar token
- **Expira em 60 dias** — requer renovacao manual periodica

### Se pixels espelho ativos
- Coletar o Pixel ID de cada pixel espelho
- Um unico `META_ACCESS_TOKEN` cobre todos via fallback — token separado por pixel nao e necessario (caso comum quando todos estao no mesmo BM)
- Se tokens distintos por pixel forem necessarios, configurar `META_ACCESS_TOKEN_MIRROR` como secret adicional (caso raro)

---

## Separacao config vs secrets

| Campo | Destino | Wrangler secret name |
|---|---|---|
| `pixel_id` | Config JSON (`SITE_CONFIG`) | — |
| `pixel_ids_mirror` | Config JSON (`SITE_CONFIG`) — array, omitir se nao tiver espelhos | — |
| `access_token` | Wrangler secret | `META_ACCESS_TOKEN` |

**NUNCA incluir access tokens no Config JSON.** Configurar via `wrangler secret bulk` (portavel em
bash, zsh e PowerShell):
```bash
# secrets.json: {"META_ACCESS_TOKEN": "{access_token}"}
npx wrangler secret bulk secrets.json
rm secrets.json                          # PowerShell: Remove-Item secrets.json -Force
```

> **NUNCA** usar `echo "{access_token}" | npx wrangler secret put META_ACCESS_TOKEN`. No
> Windows/PowerShell o pipe acrescenta CRLF, o secret e gravado com whitespace e o header
> `Authorization: Bearer <token>\r\n` derruba a conexao — todo evento Meta grava `status_code = 0` +
> `Error: Network connection lost.`, que **parece erro de rede** e manda a investigacao para o lugar
> errado. Ver o Step 3b do `overview.md`.

Um unico secret cobre o pixel primario e todos os pixels espelho via fallback no codigo.

---

## Guard de duplo carregamento

O script web tem um guard no topo do IIFE:

```js
if (window.__MARCA_TRACKING_LOADED__) return;
window.__MARCA_TRACKING_LOADED__ = true;
```

Isso garante que, mesmo que o `<script>` seja incluido multiplas vezes na pagina (dois tags, plugin WordPress, page builder), o script so executa uma vez — nenhum pixel e inicializado duas vezes e nenhum evento e disparado em duplicata.

**Diagnostico:** se o Meta Pixel Helper reportar eventos duplicados mesmo com o guard ativo, o disparo extra vem de fora do nosso script — tipicamente um plugin WordPress (PixelYourSite, Meta for WordPress), tema com pixel hardcoded no `header.php`, ou Google Tag Manager com tag de PageView configurada. Nesses casos, remover o pixel duplicado na origem resolve o problema.

---

## Validacao (Step 4)

1. Acesse **Meta Events Manager** > selecionar pixel > **Testar Eventos**
2. Insira a URL do site com `?debug=1`
3. Execute a acao (ex: abrir a pagina, preencher formulario)
4. O evento deve aparecer em tempo real no painel
5. Verificar que aparece "Servidor" como origem — confirma que o CAPI esta funcionando

Se houver pixels espelho ativos: verificar em cada pixel separadamente.

**Na tabela `events` do D1:**
```
PageView | meta_ads | web | collect | 200 |
Lead     | meta_ads | web | collect | 200 |
```
Status 200 = sucesso para todos os eventos Meta.
