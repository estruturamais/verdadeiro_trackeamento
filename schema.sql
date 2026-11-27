-- =============================================================
-- Schema D1 — Sistema de Tracking Proprietario
-- =============================================================

-- 4.1 Tabela user_store
CREATE TABLE IF NOT EXISTS user_store (
  marca_user      TEXT PRIMARY KEY,
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  -- Dados do browser (gravados pelo web.js via Beacon)
  ip              TEXT,
  user_agent      TEXT,
  fbp             TEXT,
  fbc             TEXT,
  ttp             TEXT,
  ttclid          TEXT,
  ga_client_id    TEXT,
  ga_session_id   TEXT,
  ga_session_count TEXT,
  ga_timestamp    TEXT,
  -- Click ids do Google (auto-tagging). Primeiro nao-vazio gruda (COALESCE/NULLIF):
  -- e o clique que trouxe o visitante que atribui a conversao offline no Google Ads.
  gclid           TEXT,
  wbraid          TEXT,
  gbraid          TEXT,
  page_url        TEXT,
  -- Dados do usuario (gravados no form submit OU de cookies)
  email           TEXT,
  phone           TEXT,
  fullname        TEXT,
  -- Dados de geolocalizacao
  city            TEXT,
  state           TEXT,
  country         TEXT,
  zip             TEXT
);

-- FDV merge por e-mail: quando o webhook de compra nao traz o indexador
-- (compra organica/digitada, renovacao de assinatura que e 100% server-side),
-- `getUserStoreByEmail` recupera a sessao pela linha mais recente do mesmo e-mail.
-- Sem o indice o merge ainda funciona, mas faz full scan. Ver migrations/005 e 006.
-- COLLATE NOCASE de proposito: a consulta compara em NOCASE e um indice BINARY nao a atende.
-- Parcial `<> ''` (o upsert grava '' e nao NULL para quem nao tem e-mail): so quem tem e-mail entra no indice.
CREATE INDEX IF NOT EXISTS idx_user_store_email_nocase ON user_store (email COLLATE NOCASE) WHERE email <> '';

-- Limpeza (DELETE ... WHERE updated_at < -90 dias): sem este indice cada limpeza varre a tabela. Ver migrations/006.
CREATE INDEX IF NOT EXISTS idx_user_store_updated_at ON user_store (updated_at);

-- NOTA: a tabela `subscriptions` (SaaS por assinatura) NAO esta neste schema de
-- proposito. Ela e criada por `migrations/004_add_subscriptions_table.sql`, e SO
-- em projeto que liga `subscription_tracking` no SITE_CONFIG — num projeto de
-- compra unica ela nunca receberia uma linha e ficaria orfa. Ver .claude/playbooks/saas.md.

-- 4.3 Tabela events
CREATE TABLE IF NOT EXISTS events (
  id            INTEGER PRIMARY KEY,
  timestamp     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  site_id       TEXT    NOT NULL,
  event_name    TEXT    NOT NULL,
  event_id      TEXT,
  platform      TEXT    NOT NULL,
  channel       TEXT    NOT NULL,
  source        TEXT    NOT NULL,
  status_code   INTEGER,
  request_ms    INTEGER,
  sent_payload      TEXT,
  error_message     TEXT,
  response_payload  TEXT,
  marca_user        TEXT,
  source_ip     TEXT,
  user_agent    TEXT,
  -- UTMs do lado WEB (jornada). Populadas SO no insert do beacon (platform='collect'),
  -- cruas, a partir de body.utm_data. Demais linhas (despacho por plataforma) ficam NULL.
  utm_source    TEXT,
  utm_medium    TEXT,
  utm_campaign  TEXT,
  utm_term      TEXT,
  utm_content   TEXT
);

CREATE INDEX IF NOT EXISTS idx_events_site_time   ON events (site_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_events_event_id    ON events (event_id);
CREATE INDEX IF NOT EXISTS idx_events_platform    ON events (platform, status_code);
CREATE INDEX IF NOT EXISTS idx_events_timestamp   ON events (timestamp);

-- 4.4 Tabela webhook_raw
-- Sem UNIQUE em (site_id, gateway, order_id): webhook_raw e' input log puro,
-- todo payload recebido e' gravado, mesmo se duplicado. Dedup de dispatch e'
-- feito em codigo via SELECT por (order_id, processed=1).
CREATE TABLE IF NOT EXISTS webhook_raw (
  id          INTEGER PRIMARY KEY,
  timestamp   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  site_id     TEXT    NOT NULL,
  gateway     TEXT    NOT NULL,
  order_id    TEXT,
  payload     TEXT    NOT NULL,
  processed   INTEGER NOT NULL DEFAULT 0,
  error       TEXT,
  -- Enriquecimento da venda (preenchido pelo UPDATE pos-parse, chave id=rawId).
  -- marca_user/value cruzam com user_store/analise; utm_* = last-click da venda (cru).
  marca_user  TEXT,
  value       TEXT,
  utm_source  TEXT,
  utm_medium  TEXT,
  utm_campaign TEXT,
  utm_term    TEXT,
  utm_content TEXT
);

CREATE INDEX IF NOT EXISTS idx_webhook_raw_site_time ON webhook_raw (site_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_webhook_raw_gateway   ON webhook_raw (gateway, processed);
-- Indice para dedup: busca rapida por order_id ja processado
CREATE INDEX IF NOT EXISTS idx_webhook_raw_dedup     ON webhook_raw (site_id, gateway, order_id, processed);
-- Limpeza do webhook_raw (DELETE ... WHERE timestamp < -14 dias): o indice por site_id nao a atende. Ver migrations/006.
CREATE INDEX IF NOT EXISTS idx_webhook_raw_timestamp ON webhook_raw (timestamp);

-- 4.5 Retention (executado pelo Scheduled Worker diariamente as 03:00 UTC)
-- DELETE FROM events WHERE timestamp < datetime('now', '-30 days');
-- DELETE FROM webhook_raw WHERE timestamp < datetime('now', '-30 days');
-- DELETE FROM user_store WHERE updated_at < datetime('now', '-90 days');
