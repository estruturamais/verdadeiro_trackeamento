(function() {
  'use strict';

  // Guard: garante que o script só executa uma vez por página,
  // mesmo que o <script> seja incluído múltiplas vezes.
  if (window.__MARCA_TRACKING_LOADED__) return;
  window.__MARCA_TRACKING_LOADED__ = true;

  /*__CONFIG__*/
  /*__MARCA_USER__*/

  var __CONFIG__ = (typeof __CONFIG__ !== 'undefined') ? __CONFIG__ : {};

  // ============================================================
  // MODULE 1 — Identification (SPEC 2.1)
  // ============================================================

  // Dominio registravel (eTLD+1) — espelho de getRegistrableDomain/getCookieDomain em
  // src/worker/shared/helpers.js (manter as listas iguais). Os 2 ultimos rotulos do host
  // davam `com.br` em `www.exemplo.com.br`: o cookie `domain=.com.br` e rejeitado pelo
  // navegador e `pay.kiwify.com.br` passava por link INTERNO (sem indexador no checkout).
  // Declarado ANTES do primeiro uso no carregamento: uma tabela `var` mais abaixo no
  // arquivo ainda estaria undefined quando este modulo grava o cookie.
  var SECOND_LEVEL_LABELS = {
    com: 1, net: 1, org: 1, gov: 1, edu: 1, mil: 1, co: 1, ac: 1, or: 1, ne: 1, go: 1, gob: 1, nom: 1,
    info: 1, biz: 1, gr: 1, adv: 1, art: 1, eco: 1, ind: 1, inf: 1, rec: 1, srv: 1, tur: 1, tv: 1,
    vet: 1, med: 1, eng: 1, esp: 1, jor: 1, pro: 1, psi: 1, id: 1, me: 1, ltd: 1, plc: 1, sch: 1, 'in': 1
  };
  var PLATFORM_SUFFIXES = {
    'pages.dev': 1, 'workers.dev': 1, 'vercel.app': 1, 'netlify.app': 1, 'github.io': 1,
    'web.app': 1, 'firebaseapp.com': 1, 'herokuapp.com': 1
  };

  // Sem ponto (`exemplo.com.br`); '' para IP, `localhost` ou o proprio sufixo publico.
  function getRegistrableDomain(hostname) {
    var host = String(hostname || '').trim().toLowerCase();
    if (!host || host.charAt(0) === '[') return '';
    host = host.replace(/:\d+$/, '').replace(/\.$/, '');
    if (!host || host.indexOf(':') !== -1 || /^[\d.]+$/.test(host)) return '';
    var parts = host.split('.');
    var n = parts.length;
    if (n < 2) return '';
    for (var i = 0; i < n; i++) if (!parts[i]) return '';
    var take = (PLATFORM_SUFFIXES.hasOwnProperty(parts[n - 2] + '.' + parts[n - 1]) ||
      (parts[n - 1].length === 2 && SECOND_LEVEL_LABELS.hasOwnProperty(parts[n - 2]))) ? 3 : 2;
    return n < take ? '' : parts.slice(-take).join('.');
  }

  // Domain= do cookie com o ponto, ou '' para omitir o atributo (host-only, aceito).
  // `cookie_domain` do SITE_CONFIG vence, se o host estiver dentro dele.
  function getCookieDomain(hostname) {
    var host = String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
    var cfg = String(__CONFIG__.cookie_domain || '').trim().toLowerCase().replace(/^\.+/, '');
    if (cfg && getRegistrableDomain(cfg) &&
        (host === cfg || host.slice(-(cfg.length + 1)) === '.' + cfg)) return '.' + cfg;
    var root = getRegistrableDomain(host);
    return root ? '.' + root : '';
  }

  // Chave de "mesmo site" para o isExternal: o dominio registravel, ou o host inteiro
  // quando nao ha um (localhost, IP).
  function siteKey(hostname) {
    return getRegistrableDomain(hostname) || String(hostname || '').toLowerCase();
  }

  function generateEventId() {
    var timestamp = Date.now();
    var uuid;
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      uuid = crypto.randomUUID();
    } else {
      uuid = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
        var r = Math.random() * 16 | 0;
        var v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
      });
    }
    return timestamp + '-' + uuid;
  }

  // Identidade que ESTE navegador ja tem, sempre sob a chave `marca_user` — o mesmo nome
  // do campo do payload, das colunas do D1, do indexador dos gateways sem parametro
  // proprio e do Set-Cookie do Worker (serve-webjs.js e collect/event.js). Ordem: cookie
  // legivel pelo JS -> localStorage -> sessionStorage. Cada leitura isolada: storage
  // bloqueado (iframe sandbox, modo restrito) lanca, e nao pode derrubar as outras fontes.
  function readMarcaUserLocal() {
    try {
      var m = document.cookie.match(/(?:^|;\s*)marca_user=([^;]+)/);
      if (m && m[1]) return m[1];
    } catch(e) {}
    try { var l = localStorage.getItem('marca_user'); if (l) return l; } catch(e) {}
    try { var s = sessionStorage.getItem('marca_user'); if (s) return s; } catch(e) {}
    return '';
  }

  // Grava nas tres fontes. O cookie do Worker e HttpOnly (invisivel ao JS): a copia
  // legivel e a que o readMarcaUserLocal() encontra na pagina seguinte.
  function persistMarcaUser(id) {
    try { localStorage.setItem('marca_user', id); } catch(e) {}
    try { sessionStorage.setItem('marca_user', id); } catch(e) {}
    try {
      var cd = getCookieDomain(window.location.hostname);
      document.cookie = 'marca_user=' + id + ';path=/;max-age=63072000;SameSite=Lax' + (cd ? ';domain=' + cd : '');
    } catch(e) {}
  }

  // Precedencia: a identidade LOCAL vence a cunhada pelo servidor. O Worker injeta
  // `var __MARCA_USER__="..."` no topo do script e, por hoisting de `var`, o antigo
  // `typeof __MARCA_USER__ !== 'undefined'` era sempre verdadeiro: o storage nunca era
  // consultado e ainda era regravado com o valor do servidor — que e um id NOVO toda vez
  // que o cookie nao volta ao Worker (cookie rejeitado, Worker em outro site). O valor do
  // servidor fica de fallback para o navegador sem nada local; por ultimo, gera um id.
  var __MARCA_USER_SRV__ = (typeof __MARCA_USER__ !== 'undefined' && __MARCA_USER__) ? __MARCA_USER__ : '';
  var __MARCA_USER__ = readMarcaUserLocal() || __MARCA_USER_SRV__ || generateEventId();
  persistMarcaUser(__MARCA_USER__);

  // ============================================================
  // MODULE 2 — Transfer (SPEC 2.2)
  // ============================================================

  var GATEWAYS = (__CONFIG__ && __CONFIG__.gateways_config) ? __CONFIG__.gateways_config : {
    hotmart: {
      domains: ['hotmart.com', 'hotmart.com.br', 'pay.hotmart.com', 'go.hotmart.com'],
      caminho: 'sck',
      indexador: 'xcod',
      user_params: { email: 'email', phone: 'phonenumber', name: 'name' }
    },
    kiwify: {
      domains: ['kiwify.com', 'kiwify.com.br', 'pay.kiwify.com.br'],
      caminho: 'caminho',
      indexador: 'sck'
    },
    ticto: {
      domains: ['ticto.com.br', 'ticto.app', 'checkout.ticto.app', 'checkout.ticto.com.br'],
      caminho: 'caminho',
      indexador: 'sck'
    },
    kirvano: {
      domains: ['kirvano.com', 'pay.kirvano.com'],
      caminho: 'caminho',
      indexador: 'src'
    },
    eduzz: {
      domains: ['eduzz.com', 'eduzz.com.br', 'chk.eduzz.com', 'sun.eduzz.com'],
      caminho: 'caminho',
      indexador: 'utm_term'
    },
    lastlink: {
      // Lastlink nao tem parametro de rastreamento proprio: usamos a chave 'marca_user'
      // como indexador (preserva todas as UTMs). Volta na Data.Purchase.OriginUrl (ver lastlink.js).
      domains: ['lastlink.com', 'lastlink.com.br', 'pay.lastlink.com'],
      caminho: 'caminho',
      indexador: 'marca_user'
    },
    perfectpay: {
      domains: ['perfectpay.com.br', 'checkout.perfectpay.com.br'],
      caminho: 'caminho',
      indexador: 'utm_perfect'
    },
    // PagTrust = Hotmart (mesmo payload, e o parser e o da Hotmart: le o id em `origin.xcod` e as
    // UTMs em `origin.sck`). Antes da 1.9.3 tinha `indexador: 'sck'`, que gravava o id no mesmo
    // campo das UTMs e o webhook nunca o achava no xcod.
    pagtrust: {
      domains: ['pagtrust.com', 'pagtrust.com.br', 'checkout.pagtrust.com.br'],
      caminho: 'sck',
      indexador: 'xcod',
      user_params: { email: 'email', phone: 'phonenumber', name: 'name' }
    },
    payt: {
      domains: ['payt.com.br', 'checkout.payt.com.br', 'payt.site'],
      caminho: 'caminho',
      indexador: 'src'
    },
    hubla: {
      // Hubla nao tem parametro de rastreamento proprio: usamos a chave 'marca_user'
      // como indexador. Volta na URL da paymentSession (ver hubla.js).
      domains: ['hubla.com.br', 'pay.hubla.com.br', 'checkout.hubla.com.br'],
      caminho: 'caminho',
      indexador: 'marca_user'
    },
    tutory: {
      // Tutory nao tem parametro de rastreamento proprio: usamos a chave
      // 'marca_user' como indexador (preserva todas as UTMs valiosas). O valor
      // injetado aqui volta na URL do checkout dentro do webhook (ver tutory.js).
      domains: ['plataformatutory.com.br'],
      caminho: 'caminho',
      indexador: 'marca_user'
    }
  };

  // SPA mode (opt-in), ESCOPADO por slug/subdominio.
  // Default OFF: sites tradicionais/multi-gateway nao mudam de comportamento.
  // `spa_mode.locations[]` diz ONDE o comportamento de quiz/SPA vale e PRE-FIXA o
  // gateway daquele local — `match` = prefixo de slug ("/quiz") ou host
  // ("quiz.site.com"); `gateways` = qual gateway aquele local usa. Assim o
  // marca_user entra no INDEXADOR CORRETO (viabiliza o FDV merge no Purchase), e
  // paginas fora das locations seguem 100% tradicionais (sem poluicao de URL, sem
  // element_click). Sem `locations` mas com enabled:true, o dominio inteiro e' SPA
  // (usa spa_mode.gateways) — retrocompat.
  var SPA_MODE = (__CONFIG__ && __CONFIG__.spa_mode) || null;
  var SPA_MODE_ENABLED = !!(SPA_MODE && SPA_MODE.enabled);

  function matchesSpaLocation(loc) {
    if (!loc || !loc.match) return false;
    var m = String(loc.match);
    if (m.charAt(0) === '/') {
      return window.location.pathname.indexOf(m) === 0; // prefixo de slug
    }
    var host = window.location.hostname.toLowerCase();
    var mm = m.toLowerCase();
    // host exato OU subdominio (host termina com ".mm")
    return host === mm || (host.length > mm.length && host.indexOf('.' + mm) === host.length - (mm.length + 1));
  }

  // Location SPA que casa a pagina atual (ou null). Sem `locations` mas enabled =>
  // location implicita cobrindo o dominio inteiro, com os gateways globais.
  function getSpaLocation() {
    if (!SPA_MODE_ENABLED) return null;
    var locs = SPA_MODE.locations;
    if (!locs || !locs.length) return { gateways: SPA_MODE.gateways || null };
    for (var i = 0; i < locs.length; i++) {
      if (matchesSpaLocation(locs[i])) return locs[i];
    }
    return null;
  }

  function getCookie(name) {
    var match = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/([\.$?*|{}\(\)\[\]\\\/\+^])/g, '\\$1') + '=([^;]*)'));
    return match ? decodeURIComponent(match[1]) : undefined;
  }

  function getUtmData() {
    var parametros = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id'];
    var url = new URL(window.location.href);
    var params = url.searchParams;
    var referrer = document.referrer;
    var utms = {};

    params.forEach(function(value, key) {
      if (parametros.indexOf(key) !== -1) {
        utms[key] = value;
      }
    });

    if (referrer) {
      try {
        var referrerUrl = new URL(referrer);
        if (referrerUrl.hostname !== window.location.hostname) {
          if (utms['utm_source'] === undefined) {
            utms['utm_source'] = referrerUrl.hostname;
            utms['utm_medium'] = 'referral';
          }
        } else {
          if (utms['utm_source'] === undefined) {
            utms['utm_source'] = 'direct';
          }
        }
      } catch(e) {
        if (utms['utm_source'] === undefined) {
          utms['utm_source'] = 'direct';
        }
      }
    } else {
      if (utms['utm_source'] === undefined) {
        utms['utm_source'] = 'direct';
      }
    }

    parametros.forEach(function(el) {
      if (utms[el] === undefined) {
        utms[el] = '';
      }
    });

    return utms;
  }

  // Click ids do Google (GADS-11). Ficam FORA do getUtmData de proposito: o `sck`
  // e posicional (buildSckString) e a propagacao de UTM para o checkout usa listas
  // fixas — incluir os click ids ali mudaria o formato que os gateways ja parseiam.
  // Sao mesclados so no payload do beacon; o user_store guarda o PRIMEIRO nao-vazio
  // (COALESCE/NULLIF), que e a semantica certa: o clique que trouxe o visitante.
  function getClickIds() {
    var ids = {};
    var chaves = ['gclid', 'wbraid', 'gbraid'];
    try {
      var params = new URL(window.location.href).searchParams;
      for (var i = 0; i < chaves.length; i++) {
        ids[chaves[i]] = params.get(chaves[i]) || '';
      }
    } catch(e) {
      for (var j = 0; j < chaves.length; j++) ids[chaves[j]] = '';
    }
    return ids;
  }

  function buildSckString(utms) {
    var sckOrder = [
      utms['utm_source'] || '',
      utms['utm_medium'] || '',
      utms['utm_campaign'] || '',
      utms['utm_term'] || '',
      utms['utm_content'] || '',
      utms['utm_id'] || ''
    ];
    return sckOrder.join('|');
  }

  function detectGateway(targetUrl) {
    try {
      var urlObj = new URL(targetUrl, window.location.origin);
      var hostname = urlObj.hostname.toLowerCase();

      for (var gatewayName in GATEWAYS) {
        if (!GATEWAYS.hasOwnProperty(gatewayName)) continue;
        var gateway = GATEWAYS[gatewayName];

        for (var i = 0; i < gateway.domains.length; i++) {
          var domain = gateway.domains[i].toLowerCase();
          var suffix = '.' + domain;
          // Match exato OU subdominio (hostname termina com ".dominio").
          // Ancorar no final evita o falso positivo de indexOf===-1 quando o
          // dominio da lista e' mais longo que o hostname.
          if (hostname === domain ||
              (hostname.length > domain.length &&
               hostname.indexOf(suffix) === hostname.length - suffix.length)) {
            return {
              name: gatewayName,
              caminho: gateway.caminho,
              indexador: gateway.indexador
            };
          }
        }
      }
    } catch(e) {}
    return null;
  }

  function addParamsToUrl(url) {
    var newUrl;
    try {
      newUrl = new URL(url, window.location.origin);
    } catch(e) {
      return url;
    }

    var existingParams = new URLSearchParams(newUrl.search);
    var pageUtms = getUtmData();
    // Por dominio registravel (siteKey): `pay.kiwify.com.br` e externo a `lp.exemplo.com.br`.
    var isExternal = siteKey(newUrl.hostname) !== siteKey(window.location.hostname);

    // User data from cookies (inline — avoids naming conflict with Module 4 getUserData)
    var email = getCookie('marca_email') || '';
    var phone = getCookie('marca_phone') || '';
    var name = getCookie('marca_name') || '';
    var userId = __MARCA_USER__ || readMarcaUserLocal();

    // UTMs do link de destino tem prioridade; se ausentes, usa UTMs da pagina atual
    var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id'];
    var utms = {};
    UTM_KEYS.forEach(function(key) {
      utms[key] = existingParams.get(key) || pageUtms[key] || '';
    });
    UTM_KEYS.forEach(function(key) {
      if (utms[key]) existingParams.set(key, utms[key]);
    });

    if (isExternal) {
      var gateway = detectGateway(newUrl.href);

      // user_params: usa mapeamento do gateway se existir, senao default (padrao Hotmart)
      var defaultUserParams = { email: 'email', phone: 'phonenumber', name: 'name' };
      var userParams = (gateway && gateway.user_params) ? gateway.user_params : defaultUserParams;

      if (email) existingParams.set(userParams.email, email);
      if (phone) existingParams.set(userParams.phone, phone.length > 2 ? phone.substring(2) : phone);
      if (name) existingParams.set(userParams.name, name);

      if (gateway) {
        // Remove params de tracking de todos os gateways para evitar contaminacao entre paginas
        var UTM_SET = { utm_source: 1, utm_medium: 1, utm_campaign: 1, utm_term: 1, utm_content: 1, utm_id: 1 };
        var PRESERVE_SET = { src: 1 };
        var toClean = { indexador: 1, caminho: 1 };
        for (var gn in GATEWAYS) {
          if (!GATEWAYS.hasOwnProperty(gn)) continue;
          var gc = GATEWAYS[gn];
          if (!UTM_SET[gc.caminho] && !PRESERVE_SET[gc.caminho]) toClean[gc.caminho] = 1;
          if (!UTM_SET[gc.indexador] && !PRESERVE_SET[gc.indexador]) toClean[gc.indexador] = 1;
        }
        Object.keys(toClean).forEach(function(p) { existingParams.delete(p); });

        var sckString = buildSckString(utms);
        existingParams.set(gateway.caminho, sckString);
        if (userId) {
          existingParams.set(gateway.indexador, userId);
        }
        if (__CONFIG__.debug || getUrlParam('debug') === '1') {
          console.log('[Tracking] Gateway detected: ' + gateway.name + ' | ' + gateway.caminho + '=' + sckString + ' | ' + gateway.indexador + '=' + userId);
        }
      } else {
        var sckStringFallback = buildSckString(utms);
        existingParams.set('caminho', sckStringFallback);
        if (userId) {
          existingParams.set('indexador', userId);
        }
      }
    } else if (userId) {
      // Injecao same-origin (gated por spa_mode): sites quiz/SPA copiam
      // window.location.search da propria pagina para a URL do checkout. So injeta
      // quando a pagina atual casa uma `spa_mode.location` — e injeta SO o indexador
      // (nunca o caminho, que codifica UTMs em key=value:: e poluiria a barra) do(s)
      // gateway(s) PRE-FIXADO(s) daquela location. Assim o marca_user chega ao
      // gateway no parametro certo (Purchase mantem external_id/match → FDV merge).
      // Fora das locations este ramo nao roda — zero mudanca para paginas tradicionais.
      var spaLoc = getSpaLocation();
      if (spaLoc) {
        var allowedGw = spaLoc.gateways || null;
        for (var gwName in GATEWAYS) {
          if (!GATEWAYS.hasOwnProperty(gwName)) continue;
          if (allowedGw && allowedGw.indexOf(gwName) === -1) continue;
          var gwConf = GATEWAYS[gwName];
          if (gwConf && gwConf.indexador && !existingParams.get(gwConf.indexador)) {
            existingParams.set(gwConf.indexador, userId);
          }
        }
      }
    }

    newUrl.search = existingParams.toString();
    return newUrl.toString();
  }

  function handleLinkClicks(e) {
    var target = e.target.closest('a');
    if (!target) return;

    var href = target.href;
    if (!href) return;

    if (href.indexOf('javascript:') === 0 || href.indexOf('mailto:') === 0 || href.indexOf('tel:') === 0) return;

    try {
      var targetUrl = new URL(href, window.location.origin);
      var currentUrl = new URL(window.location.href);

      if (targetUrl.origin === currentUrl.origin &&
          targetUrl.pathname === currentUrl.pathname &&
          targetUrl.hash && targetUrl.hash.length > 1 &&
          targetUrl.search === currentUrl.search) {
        return;
      }
    } catch(err) {
      return;
    }

    // Fire trigger events based on config
    var matchedTrigger = null;
    try {
      var triggers = __CONFIG__.triggers || {};
      for (var triggerName in triggers) {
        if (!triggers.hasOwnProperty(triggerName)) continue;
        var trigger = triggers[triggerName];
        if (trigger.type !== 'link_click' || !trigger.match) continue;
        var patterns = trigger.match.split('|');
        for (var p = 0; p < patterns.length; p++) {
          if (href.indexOf(patterns[p]) !== -1) {
            matchedTrigger = triggerName;
            if (__CONFIG__.debug || getUrlParam('debug') === '1') {
              console.log('[Tracking] Link click \u2192 ' + triggerName + ': ' + href);
            }
            fireTrigger(triggerName, {});
            break;
          }
        }
        if (matchedTrigger) break;
      }
    } catch(err) {
      if (__CONFIG__.debug) console.error('[Tracking] Link click trigger error:', err);
    }

    var newUrl = addParamsToUrl(href);
    if (newUrl !== href) {
      target.href = newUrl;
    }

    // Wait for Tags: delay navigation to let beacon and pixels fire
    if (matchedTrigger && target.getAttribute('target') !== '_blank') {
      e.preventDefault();
      setTimeout(function() {
        window.location.href = newUrl || href;
      }, 500);
    }
  }

  // ============================================================
  // MODULE 2b — Checkout em quiz/SPA (element_click)
  // ============================================================
  // Em funil/quiz o botao de compra costuma ser <button>/<div> que navega via
  // window.location. Location e [LegacyUnforgeable] no Chrome/Firefox (o patch do
  // setter e' silenciosamente ignorado), entao o disparo do InitiateCheckout tem
  // que ser click-based, NUNCA interceptando a navegacao. Ver
  // .claude/references/spa-checkout-tracking.md. Tudo aqui e' aditivo: so atua em
  // triggers type==='element_click' — nao toca em link_click/form_submit.

  // InitiateCheckout uma vez por visita de pagina (guard sem reset — a SPA
  // nao recarrega ate ir ao checkout). Todos os caminhos novos passam por aqui.
  var _icFired = false;
  function fireCheckoutOnce() {
    if (_icFired) return;
    _icFired = true;
    fireTrigger('initiate_checkout', {});
  }

  // require_navigation — arma no clique e so dispara se a pagina realmente
  // sair (pagehide / visibilitychange=hidden). Distingue o botao de checkout (navega
  // p/ fora) dos botoes de scroll/etapa; independe do texto. Janela ~2,5s.
  var _pendingNavFire = null, _pendingNavAt = 0;
  function armNavigationFire(fireFn) { _pendingNavFire = fireFn; _pendingNavAt = Date.now(); }
  function flushNavigationFire() {
    if (_pendingNavFire && (Date.now() - _pendingNavAt) < 2500) {
      var f = _pendingNavFire;
      _pendingNavFire = null;
      try { f(); } catch (e) {}
    }
  }

  // Casa por texto visivel (OR por '|', case-insensitive).
  function elementTextMatches(el, patternStr) {
    if (!patternStr) return true;
    var txt = String(el.textContent || el.value || '').toLowerCase();
    var pats = String(patternStr).split('|');
    for (var i = 0; i < pats.length; i++) {
      var p = pats[i].trim().toLowerCase();
      if (p && txt.indexOf(p) !== -1) return true;
    }
    return false;
  }

  // Dispara no clique (capture-phase, antes de o builder navegar). Casa por
  // seletor CSS (default abrange <button>/<a>/[role=button]/inputs) e/ou texto.
  function handleElementClicks(e) {
    var triggers = (__CONFIG__ && __CONFIG__.triggers) || {};
    for (var name in triggers) {
      if (!triggers.hasOwnProperty(name)) continue;
      var t = triggers[name];
      if (!t || t.type !== 'element_click') continue;
      var sel = t.selector || 'a,button,[role="button"],input[type="submit"],input[type="button"]';
      var el = e.target && e.target.closest ? e.target.closest(sel) : null;
      if (!el || !elementTextMatches(el, t.text)) continue;
      var fireFn = (name === 'initiate_checkout')
        ? fireCheckoutOnce
        : (function(n) { return function() { fireTrigger(n, {}); }; })(name);
      if (t.require_navigation) armNavigationFire(fireFn);  // require_navigation
      else fireFn();
      if (__CONFIG__.debug || getUrlParam('debug') === '1') {
        console.log('[Tracking] element_click → ' + name + (t.require_navigation ? ' (armado p/ navegacao)' : ''));
      }
    }
  }

  // Deteccao AUTOMATICA de checkout nas locations SPA (quiz/funnel) — escopada.
  // Ativa SO quando a pagina casa uma `spa_mode.location`: arma no clique e dispara
  // no pagehide (require_navigation implicito), distinguindo o botao que redireciona
  // dos de etapa/scroll sem depender de texto/seletor. Convive com o `link_click`
  // tradicional (paginas fora das locations) — o guard `_icFired` deduplica. Assim
  // o mesmo script serve pagina tradicional E funil de quiz sem trocar nada.
  function handleSpaCheckoutClicks(e) {
    if (!getSpaLocation()) return;
    var sel = (SPA_MODE && SPA_MODE.selector) || 'a,button,[role="button"],input[type="submit"],input[type="button"]';
    var el = e.target && e.target.closest ? e.target.closest(sel) : null;
    if (!el) return;
    armNavigationFire(fireCheckoutOnce);
    if (__CONFIG__.debug || getUrlParam('debug') === '1') {
      console.log('[Tracking] SPA checkout armado (location) — dispara no pagehide');
    }
  }

  function processLink(link) {
    var href = link.getAttribute('href');
    if (!href) return;
    if (href.indexOf('javascript:') === 0 || href.indexOf('mailto:') === 0 || href.indexOf('tel:') === 0) return;
    if (href.indexOf('#') === 0) return;

    var newUrl = addParamsToUrl(href);
    if (newUrl !== href) {
      link.setAttribute('href', newUrl);
    }
  }

  function processAllLinks(root) {
    var links = (root || document).querySelectorAll('a[href]');
    for (var i = 0; i < links.length; i++) {
      processLink(links[i]);
    }
  }

  function observeDynamicElements() {
    if (typeof MutationObserver === 'undefined') return;

    var observer = new MutationObserver(function(mutationsList) {
      for (var m = 0; m < mutationsList.length; m++) {
        var mutation = mutationsList[m];
        if (mutation.type === 'childList') {
          for (var n = 0; n < mutation.addedNodes.length; n++) {
            var node = mutation.addedNodes[n];
            if (node.nodeType === Node.ELEMENT_NODE) {
              if (node.tagName === 'A' && node.hasAttribute('href')) {
                processLink(node);
              }
              if (node.querySelectorAll) {
                var innerLinks = node.querySelectorAll('a[href]');
                for (var l = 0; l < innerLinks.length; l++) {
                  processLink(innerLinks[l]);
                }
              }
            }
          }
        } else if (mutation.type === 'attributes' && mutation.target.tagName === 'A') {
          processLink(mutation.target);
        }
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['href']
    });
  }

  // Reescreve a URL da propria pagina de forma segura.
  function rewriteCurrentUrl() {
    // Escape hatch p/ sites com modais/routers/PWA que reagem a mudanca de URL:
    // desliga a reescrita e cai no modo "so links externos" (ver reference).
    if (__CONFIG__ && __CONFIG__.disable_url_rewrite) return;
    var current = window.location.href;
    var augmented = addParamsToUrl(current);
    // Idempotencia: so chama replaceState se algo mudou de fato (evita loop e
    // nao dispara re-render de routers quando nao ha nada a acrescentar).
    if (augmented === current) return;
    isInternalReplace = true;
    try { history.replaceState(null, '', augmented); } catch(e) {}
    isInternalReplace = false;
  }

  function initTransfer() {
    rewriteCurrentUrl();

    processAllLinks();

    document.addEventListener('click', handleLinkClicks, true);
    document.addEventListener('click', handleElementClicks, true);   // element_click (manual)
    document.addEventListener('click', handleSpaCheckoutClicks, true); // SPA auto (escopo por location)

    // require_navigation dispara so quando a pagina realmente sai.
    window.addEventListener('pagehide', flushNavigationFire, true);
    document.addEventListener('visibilitychange', function() {
      if (document.visibilityState === 'hidden') flushNavigationFire();
    }, true);

    observeDynamicElements();

    window.addEventListener('popstate', rewriteCurrentUrl);
  }

  try {
    // SPA overrides — active immediately
    var originalPushState = history.pushState;
    history.pushState = function(state, title, url) {
      var processedUrl = url ? addParamsToUrl(url) : url;
      return originalPushState.call(history, state, title, processedUrl);
    };

    var originalReplaceState = history.replaceState;
    var isInternalReplace = false;
    history.replaceState = function(state, title, url) {
      if (isInternalReplace) return originalReplaceState.call(history, state, title, url);
      var processedUrl = url ? addParamsToUrl(url) : url;
      return originalReplaceState.call(history, state, title, processedUrl);
    };

    var originalWindowOpen = window.open;
    window.open = function(url, target, features) {
      if (url && typeof url === 'string') {
        try { url = addParamsToUrl(url); } catch(e) {}
      }
      return originalWindowOpen.call(this, url, target, features);
    };

    var origHrefDescriptor = Object.getOwnPropertyDescriptor(Location.prototype, 'href');
    if (origHrefDescriptor && origHrefDescriptor.set) {
      Object.defineProperty(Location.prototype, 'href', {
        get: origHrefDescriptor.get,
        set: function(url) {
          try { url = addParamsToUrl(url); } catch(e) {}
          origHrefDescriptor.set.call(this, url);
        },
        configurable: true,
        enumerable: true
      });
    }

    var origAssign = Location.prototype.assign;
    Location.prototype.assign = function(url) {
      try { url = addParamsToUrl(url); } catch(e) {}
      return origAssign.call(this, url);
    };

    var origLocationReplace = Location.prototype.replace;
    Location.prototype.replace = function(url) {
      try { url = addParamsToUrl(url); } catch(e) {}
      return origLocationReplace.call(this, url);
    };

    // initTransfer on DOM Ready
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initTransfer);
    } else {
      setTimeout(initTransfer, 500);
    }
  } catch(e) {}

  // ============================================================
  // MODULE 3 — Pixels (SPEC 2.3)
  // ============================================================

  function normalizePhone(phone) {
    if (!phone) return '';
    phone = phone.replace(/\D/g, '');
    if (phone.length === 10 || phone.length === 11) {
      phone = '55' + phone;
    }
    return phone;
  }

  function getUserDataFromCookies() {
    var email = getCookie('marca_email') || '';
    var phone = getCookie('marca_phone') || '';
    var name = getCookie('marca_name') || '';

    var first_name = '';
    var last_name = '';
    if (name) {
      var matchFirst = name.match(/^\s*(.+?)\s+\S+\s*$/);
      var matchLast = name.match(/^\s*.+?\s+(\S+)\s*$/);
      if (matchFirst) {
        first_name = matchFirst[1];
      } else {
        first_name = name.trim();
      }
      if (matchLast) {
        last_name = matchLast[1];
      }
    }

    return {
      email: email.toLowerCase().trim(),
      phone: normalizePhone(phone),
      first_name: first_name.toLowerCase().trim(),
      last_name: last_name.toLowerCase().trim(),
      city: (getCookie('marca_city') || '').toLowerCase().trim(),
      state: (getCookie('marca_state') || '').toLowerCase().trim(),
      country: (getCookie('marca_country') || '').toLowerCase().trim()
    };
  }

  // Pixel primario + espelhos (mesma lista usada no init e no disparo de eventos)
  function getMetaPixelIds() {
    if (!__CONFIG__.meta_pixel_id) return [];
    return [__CONFIG__.meta_pixel_id].concat(__CONFIG__.meta_pixel_ids_mirror || []);
  }

  // Proxy de primeiro dominio do pixel (FBPX): com `pixel_proxy` ligado no SITE_CONFIG, o
  // fbevents.js vem de {origem do Worker}/fb/sdk.js — nome neutro de proposito, a
  // EasyPrivacy tem regra GENERICA /fbevents.js. A base e absoluta (host de onde este
  // web.js foi servido), entao vale igual na raiz e em track.{dominio}.
  var META_PIXEL_DIRECT_SRC = 'https://connect.facebook.net/en_US/fbevents.js';
  function getMetaPixelSrc() {
    var p = __CONFIG__.meta_pixel_proxy;
    return p && p.base ? p.base + '/sdk.js' : META_PIXEL_DIRECT_SRC;
  }

  // Fallback do proxy: o sdk.js proxiado falhou (route /fb/* ausente numa instalacao
  // antiga, host SaaS devolvendo HTML 200) ou carregou sem virar o fbevents.js real (o
  // real define fbq.callMethod de forma sincrona ao executar). Carrega a URL da Meta UMA
  // vez e avisa SEMPRE, nao so em debug — config errada nao pode ser silenciosa.
  var _metaProxyFallbackDone = false;
  function metaProxyFallback(proxiedSrc) {
    if (_metaProxyFallbackDone) return;
    if (window.fbq && window.fbq.callMethod) return; // fbevents.js real executou: proxy OK
    _metaProxyFallbackDone = true;
    console.warn('[Tracking] Proxy do Meta Pixel indisponivel em ' + proxiedSrc +
      ' - carregando direto de connect.facebook.net. Confira a route /fb/* no wrangler.toml (pixel_proxy esta ligado no SITE_CONFIG).');
    var s = document.createElement('script');
    s.async = true;
    s.src = META_PIXEL_DIRECT_SRC;
    var first = document.getElementsByTagName('script')[0];
    first.parentNode.insertBefore(s, first);
  }

  function initMetaPixels() {
    var pixelIds = getMetaPixelIds();
    if (!pixelIds.length) return;

    var pixelSrc = getMetaPixelSrc();
    !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){
      n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};
      if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
      n.queue=[];t=b.createElement(e);t.async=!0;
      t.src=v;s=b.getElementsByTagName(e)[0];
      s.parentNode.insertBefore(t,s);
      if(v!==META_PIXEL_DIRECT_SRC){t.onload=t.onerror=function(){metaProxyFallback(v)}}
    }(window,document,'script',pixelSrc);

    var userData = getUserDataFromCookies();
    var advancedMatching = {
      em: userData.email,
      ph: userData.phone,
      fn: userData.first_name,
      ln: userData.last_name,
      ct: userData.city,
      st: userData.state,
      country: userData.country,
      external_id: __MARCA_USER__
    };

    // Inicializa o pixel primario e todos os espelhos com o mesmo Advanced Matching
    for (var i = 0; i < pixelIds.length; i++) {
      fbq('init', pixelIds[i], advancedMatching);
    }
  }

  function initTikTokPixel() {
    if (!__CONFIG__.tiktok_pixel_id) return;

    !function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];
      ttq.methods=['page','track','identify','instances','debug','on','off',
      'once','ready','alias','group','enableCookie','disableCookie','holdConsent',
      'revokeConsent','grantConsent'];
      ttq.setAndDefer=function(t,e){t[e]=function(){
        t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};
      for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);
      ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)
        ttq.setAndDefer(e,ttq.methods[n]);return e};
      ttq.load=function(e,n){var r='https://analytics.tiktok.com/i18n/pixel/events.js';
        var o=n&&n.partner;ttq._i=ttq._i||{};ttq._i[e]=[];ttq._i[e]._u=r;
        ttq._t=ttq._t||{};ttq._t[e+o]=+new Date;ttq._o=ttq._o||{};ttq._o[e+o]=n||{};
        var a=d.createElement('script');a.type='text/javascript';a.async=!0;a.src=r+'?sdkid='+e+'&lib='+t;
        var s=d.getElementsByTagName('script')[0];s.parentNode.insertBefore(a,s)};
      ttq.load(__CONFIG__.tiktok_pixel_id);
      ttq.page();
    }(window,document,'ttq');

    var userData = getUserDataFromCookies();
    if (userData.email || userData.phone) {
      ttq.identify({
        email: userData.email,
        phone_number: userData.phone,
        external_id: __MARCA_USER__
      });
    }
  }

  // Ponto de sincronia com o gtag para a identidade do GA4 (client_id / session_id)
  // que vai no beacon: o user_store guarda os ids REAIS que as conversoes de navegador
  // e o purchase do webhook mandam ao Measurement Protocol. Antes de o gtag.js (async)
  // processar o config, os cookies nao servem: no 1o page_view o `_ga` ainda nao
  // existe, e numa sessao nova o `_ga_<ID>` ainda guarda a sessao ANTERIOR. Quem grava
  // os cookies e o hit do page_view que o proprio gtag manda no config (ver initGtag):
  // ha container que so grava `_ga`/`_ga_<ID>` no 1o hit. Quando as callbacks do
  // `gtag('get', ...)` voltam, esse hit ja foi montado e os cookies gravados — e eles
  // viram a fonte (ver getBrowserData). Os valores do `get` ficam so de reserva.
  // Sem GA4 no config nao ha o que esperar: nasce resolvido.
  // Declarado ANTES da chamada de initGA4(): `var` sobe sem o valor, e o initGtag
  // encontraria `gaIds` undefined.
  var gaIds = { client_id: '', session_id: '', resolved: !__CONFIG__.ga4_measurement_id };
  var gaIdsWaiters = [];

  function onGaIdsResolved(cb) {
    if (gaIds.resolved) cb(); else gaIdsWaiters.push(cb);
  }

  function resolveGaIds() {
    if (gaIds.resolved) return;
    gaIds.resolved = true;
    var waiters = gaIdsWaiters;
    gaIdsWaiters = [];
    for (var i = 0; i < waiters.length; i++) { try { waiters[i](); } catch(e) {} }
  }

  // Carrega o gtag.js e CONFIGURA cada destino que o config declarar.
  //
  // Antes esta funcao so tratava o GA4: `gtag` era definido dentro dela e ela retornava
  // seco sem `ga4_measurement_id`, e o unico `gtag('config', ...)` era o do G-. O
  // destino do Google Ads (AW-) NUNCA era configurado — e o gtag.js so despacha
  // `send_to` de um destino configurado. Resultado: os eventos de navegador do Google
  // Ads (lead/contact/initiate_checkout, todos opt-in por rotulo) eram montados em
  // fireTrigger e descartados em silencio. Sem GA4 no config era pior ainda: `gtag`
  // sequer existia e a chamada lancava ReferenceError.
  function initGtag() {
    var ga4Id = __CONFIG__.ga4_measurement_id;
    // O purchase do Google Ads vai server-side (Data Manager API) e nao depende disto.
    var adsId = (__CONFIG__.google_ads_channel === 'web') ? __CONFIG__.google_ads_conversion_id : '';
    if (!ga4Id && !adsId) return;

    // O proxy /scripts/ga.js repassa o `id` para o googletagmanager; qualquer um dos
    // dois serve para trazer o runtime, e os destinos vem dos `config` abaixo.
    var script = document.createElement('script');
    script.async = true;
    script.src = '/scripts/ga.js?id=' + (ga4Id || adsId);
    document.head.appendChild(script);

    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    window.gtag = gtag;
    gtag('js', new Date());

    var debugOn = __CONFIG__.debug || getUrlParam('debug') === '1';

    if (ga4Id) {
      // O page_view do GA4 sai PELO NAVEGADOR, no config (pelo proxy proprio /g/collect do
      // server_container_url); as conversoes e o purchase seguem pelo Measurement Protocol.
      // Com `send_page_view: false` havia container que nao gravava cookie nenhum ate o 1o
      // hit: o `gtag('get')` devolvia um client_id/session_id PROVISORIO, e o hit seguinte
      // gravava OUTRO — a 1a pagina de cada visita ia para um usuario e uma sessao que nao
      // existiam. O Worker nao manda mais page_view pelo MP (contaria em dobro).
      var ga4Config = {
        send_page_view: true,
        server_container_url: (typeof window !== 'undefined' ? window.location.origin : '')
      };
      if (debugOn) ga4Config.debug_mode = true;
      gtag('config', ga4Id, ga4Config);

      // As callbacks rodam quando o gtag.js carrega e processa a fila acima.
      var pendingIds = 2;
      var gotGaId = function(field) {
        return function(value) {
          if (value) gaIds[field] = String(value);
          if (--pendingIds === 0) resolveGaIds();
        };
      };
      gtag('get', ga4Id, 'client_id', gotGaId('client_id'));
      gtag('get', ga4Id, 'session_id', gotGaId('session_id'));
    }

    // Google Ads: sem este config, todo `send_to: AW-.../rotulo` e ignorado.
    // NAO leva server_container_url — o destino AW- tem transporte proprio.
    if (adsId) {
      gtag('config', adsId);
      if (debugOn) console.log('[Tracking] Google Ads (web) configurado: ' + adsId);
    }
  }

  // Alias historico — o nome antigo segue valido para quem chamava initGA4().
  function initGA4() { return initGtag(); }

  if (__CONFIG__.debug || getUrlParam('debug') === '1') console.log('[Tracking] Verdadeiro Trackeamento v' + (__CONFIG__.vt_version || '?') + ' | @estruturamais | https://instagram.com/estruturamais');

  try { initMetaPixels(); if (__CONFIG__.debug) console.log('[Tracking] Meta Pixel initialized:', __CONFIG__.meta_pixel_id, '| src:', getMetaPixelSrc()); } catch(e) { if (__CONFIG__.debug) console.error('[Tracking] Meta Pixel init FAILED:', e); }
  try { initTikTokPixel(); if (__CONFIG__.debug) console.log('[Tracking] TikTok Pixel initialized:', __CONFIG__.tiktok_pixel_id || 'skipped'); } catch(e) { if (__CONFIG__.debug) console.error('[Tracking] TikTok init FAILED:', e); }
  try { initGA4(); if (__CONFIG__.debug) console.log('[Tracking] GA4 initialized:', __CONFIG__.ga4_measurement_id); } catch(e) { if (__CONFIG__.debug) console.error('[Tracking] GA4 init FAILED:', e); }

  // ============================================================
  // MODULE 4 — Events (SPEC 2.4)
  // ============================================================

  var EVENT_NAMES = {
    page_view:          { meta: 'PageView',          tiktok: 'Pageview',          ga4: 'page_view',       gads: null },
    contact:            { meta: 'Contact',            tiktok: 'Contact',           ga4: 'contact',         gads: 'contact' },
    lead:               { meta: 'Lead',               tiktok: 'SubmitForm',        ga4: 'generate_lead',   gads: 'lead' },
    complete_registration: { meta: 'CompleteRegistration', tiktok: 'CompleteRegistration', ga4: 'sign_up', gads: 'complete_registration' },
    // Evento CUSTOM no Meta (meta_custom): sai por fbq('trackSingleCustom', ...) em
    // vez de 'trackSingle', e o custom_data vai cru (nao passa pelo whitelist do
    // buildMetaEventData) — e assim que {method:'email'} chega ao Meta. Sem `gads`:
    // login nao e conversao de campanha, so sinal de audiencia/exclusao.
    login:              { meta: 'Login', meta_custom: true, tiktok: '',             ga4: 'login',           gads: '' },
    initiate_checkout:  { meta: 'InitiateCheckout',   tiktok: 'InitiateCheckout',  ga4: 'begin_checkout',  gads: null },
    purchase:           { meta: 'Purchase',            tiktok: 'Purchase',          ga4: 'purchase',        gads: 'purchase' }
  };

  function getUrlParam(name) {
    try {
      return new URL(window.location.href).searchParams.get(name) || '';
    } catch(e) { return ''; }
  }

  function generateFbc() {
    var fbclid = getUrlParam('fbclid');
    if (!fbclid) return '';
    return 'fb.1.' + Date.now() + '.' + fbclid;
  }

  function extractGaClientId() {
    var ga = getCookie('_ga');
    if (!ga) return '';
    var parts = ga.split('.');
    if (parts.length >= 4) return parts[2] + '.' + parts[3];
    return '';
  }

  // O nome do cookie de sessao carrega o ID da propriedade (`_ga_<ID sem "G-">`). Com
  // mais de um GA4 no site (GTM antigo, widget de terceiro), o 1o `_ga_*` do
  // document.cookie pode ser de OUTRA propriedade — por isso o nome exato. Devolve
  // TODOS os valores: o mesmo nome pode existir em dois niveis de dominio (ex.: um GTM
  // antigo gravou em outro escopo), e ai o document.cookie traz os dois.
  function findGaSessionCookies() {
    var ga4Id = __CONFIG__.ga4_measurement_id || '';
    var name = ga4Id ? '_ga_' + ga4Id.replace(/^G-/, '') : '';
    var found = [];
    var cookies = document.cookie.split(';');
    for (var i = 0; i < cookies.length; i++) {
      var c = cookies[i].trim();
      var eq = c.indexOf('=');
      if (eq <= 0) continue;
      var key = c.slice(0, eq);
      if (name ? key === name : key.indexOf('_ga_') === 0) found.push(c.slice(eq + 1));
    }
    return found;
  }

  // Le o cookie de sessao do GA4. Existem dois formatos:
  //   GS1.1.1700000000.3.1.1700000500.0.0.0           (legado: campos por posicao)
  //   GS2.1.s1700000000$o3$g1$t1700000500$j60$l0$h0   (atual: s=sessao, o=numero, t=ultimo hit)
  // As regex antigas (/s(\d+)j/ e /j(\d+)t/) nao casavam com NENHUM dos dois: o
  // session_id nunca foi extraido, e sem ele o GA4 nao liga o evento do MP a sessao do
  // navegador — o page_view nao aparecia no Tempo real nem nos relatorios por pagina.
  // Com cookie duplicado, vale o de atividade mais recente (`t`): e o que o gtag acabou
  // de atualizar. O outro e uma sessao velha que ninguem mais escreve.
  function readGaSessionCookie() {
    var best = { session_id: '', session_number: '', last_hit: '' };
    var raws = findGaSessionCookies();
    for (var i = 0; i < raws.length; i++) {
      var cur = parseGaSessionCookie(raws[i]);
      if (!cur.session_id) continue;
      if (!best.session_id || Number(cur.last_hit || 0) > Number(best.last_hit || 0)) best = cur;
    }
    return best;
  }

  function parseGaSessionCookie(raw) {
    var out = { session_id: '', session_number: '', last_hit: '' };
    try { raw = decodeURIComponent(raw); } catch(e) {}

    var gs2 = raw.match(/^GS2\.\d+\.(.*)$/);
    if (gs2) {
      var parts = gs2[1].split('$');
      for (var i = 0; i < parts.length; i++) {
        var key = parts[i].charAt(0);
        var val = parts[i].slice(1);
        if (!/^\d+$/.test(val)) continue;
        if (key === 's') out.session_id = val;
        else if (key === 'o') out.session_number = val;
        else if (key === 't') out.last_hit = val;
      }
      return out;
    }

    var p = raw.split('.');
    if (p[0] === 'GS1' && p.length >= 6) {
      if (/^\d+$/.test(p[2])) out.session_id = p[2];
      if (/^\d+$/.test(p[3])) out.session_number = p[3];
      if (/^\d+$/.test(p[5])) out.last_hit = p[5];
    }
    return out;
  }

  function getUserData(eventData) {
    eventData = eventData || {};

    var email = eventData.email || getCookie('marca_email') || '';
    email = email.toLowerCase().trim();

    var phone = eventData.phone || getCookie('marca_phone') || '';
    phone = normalizePhone(phone);

    var fullName = eventData.name || getCookie('marca_name') || '';

    var first_name = '';
    var last_name = '';
    if (fullName) {
      var matchFirst = fullName.match(/^\s*(.+?)\s+\S+\s*$/);
      var matchLast = fullName.match(/^\s*.+?\s+(\S+)\s*$/);
      first_name = matchFirst ? matchFirst[1] : fullName.trim();
      last_name = matchLast ? matchLast[1] : '';
    }

    return {
      email: email,
      phone: phone,
      first_name: first_name.toLowerCase().trim(),
      last_name: last_name.toLowerCase().trim(),
      city: (getCookie('marca_city') || '').toLowerCase().trim(),
      state: (getCookie('marca_state') || '').toLowerCase().trim(),
      country: (getCookie('marca_country') || '').toLowerCase().trim(),
      zip: '',
      ip_address: getCookie('marca_ip_address') || '',
      gender: getCookie('marca_gender') || '',
      marca_user: __MARCA_USER__
    };
  }

  function getBrowserData() {
    var gaCookie = readGaSessionCookie();
    return {
      fbp: getCookie('_fbp') || '',
      fbc: getCookie('_fbc') || (getUrlParam('fbclid') ? generateFbc() : ''),
      ttp: getCookie('_ttp') || '',
      ttclid: getCookie('ttclid') || getUrlParam('ttclid') || '',
      // Cookie PRIMEIRO, mesmo com o gtag ja pronto: na 1a visita o `gtag('get',
      // 'client_id')` responde com um id PROVISORIO, diferente do que o gtag grava no
      // `_ga` logo em seguida (reproduzido no Chrome) — e o do cookie e o que valera
      // nas paginas seguintes. O valor do `get` so cobre quem nao tem cookie.
      ga_client_id: extractGaClientId() || gaIds.client_id,
      ga_session_id: gaCookie.session_id || gaIds.session_id,
      ga_session_count: gaCookie.session_number,
      // Horario do ultimo hit do gtag (informativo). NAO e o horario do evento: o
      // Worker nao o usa mais como timestamp_micros (ver platforms/ga4.js).
      ga_timestamp: gaCookie.last_hit ? gaCookie.last_hit + '000000' : ''
    };
  }

  function evaluateCustomData(customDataConfig) {
    var result = {};
    for (var key in customDataConfig) {
      if (!customDataConfig.hasOwnProperty(key)) continue;
      var field = customDataConfig[key];

      if (typeof field === 'string') {
        result[key] = field;
        continue;
      }

      if (field.conditions && Array.isArray(field.conditions)) {
        var matched = false;
        for (var i = 0; i < field.conditions.length; i++) {
          var cond = field.conditions[i];
          try {
            if (new Function('return ' + cond['if'])()) {
              result[key] = cond.value;
              matched = true;
              break;
            }
          } catch(e) {}
        }
        if (!matched) {
          result[key] = field.fallback || '';
        }
      }
    }
    return result;
  }

  function buildMetaEventData(userData, customData) {
    var data = {};
    if (customData.value) data.value = customData.value;
    if (customData.currency) data.currency = customData.currency;
    if (customData.content_name) data.content_name = customData.content_name;
    return data;
  }

  function buildTikTokEventData(customData) {
    var data = {};
    if (customData.value) {
      data.value = customData.value;
      data.currency = customData.currency || 'BRL';
    }
    return data;
  }


  function sendTrackingBeacon(eventName, eventId, userData, browserData, customData, qualification) {
    var payload = {
      site_id: __CONFIG__.site_id,
      event: eventName,
      event_id: eventId,
      timestamp: Date.now(),
      page_url: window.location.href,
      page_title: document.title,
      marca_user: __MARCA_USER__,

      user_data: {
        email: userData.email,
        phone: userData.phone,
        first_name: userData.first_name,
        last_name: userData.last_name,
        city: userData.city,
        state: userData.state,
        country: userData.country,
        zip: userData.zip || '',
        ip_address: userData.ip_address || '',
        gender: userData.gender || ''
      },

      browser_data: {
        fbp: browserData.fbp,
        fbc: browserData.fbc,
        ttp: browserData.ttp,
        ttclid: browserData.ttclid,
        ga_client_id: browserData.ga_client_id,
        ga_session_id: browserData.ga_session_id,
        ga_session_count: browserData.ga_session_count,
        ga_timestamp: browserData.ga_timestamp
      },

      // UTMs + click ids do Google (gclid/wbraid/gbraid) no mesmo campo: o Worker
      // grava os tres no user_store e o conector do Google Ads os usa em adIdentifiers.
      utm_data: (function() {
        var u = getUtmData();
        var c = getClickIds();
        for (var k in c) { if (c[k]) u[k] = c[k]; }
        return u;
      })(),

      custom_data: customData
    };

    // Qualificacao (Modulo 7): respostas/extras/resultado vao em campo dedicado,
    // fora do custom_data (que segue so com lead_score/lead_tier p/ o Meta CAPI).
    // O Worker grava no Sheets via config.qualification.questions[].sheet_col.
    if (qualification) payload.qualification = qualification;

    var url = __CONFIG__.collect_url || '/collect/event';
    try {
      var blob = new Blob([JSON.stringify(payload)], {type: 'application/json'});
      navigator.sendBeacon(url, blob);
    } catch(e) {
      try {
        var xhr = new XMLHttpRequest();
        xhr.open('POST', url, true);
        xhr.setRequestHeader('Content-Type', 'application/json');
        xhr.send(JSON.stringify(payload));
      } catch(e2) {}
    }
  }

  // O beacon do page_view nao pode sair no instante em que este script roda: ele e o
  // 1o elemento do <head>, ANTES do <title> (document.title vazio) e antes de o gtag.js
  // (async) mandar o page_view do GA4, que e o hit que grava `_ga`/`_ga_<ID>`. O beacon
  // alimenta Meta e TikTok e grava no user_store o client_id e a sessao REAIS, lidos dos
  // cookies que esse hit acabou de gravar (ver gaIds). Entao
  // ele espera as duas coisas, com teto: gtag bloqueado ou lento nao pode custar o
  // evento, e se o visitante sair antes, envia o que tiver (sendBeacon sobrevive ao
  // unload). Com Meta no config espera tambem o `_fbp`, no mesmo teto: o pixel so cria
  // o cookie depois de carregar o fbevents.js, e na 1a pagina o beacon saia antes — a
  // CAPI do page_view ia sem fbp. `_ttp` e os demais sao relidos no envio.
  var PAGE_VIEW_MAX_WAIT_MS = 3000;

  function fbpPronto() {
    return !__CONFIG__.meta_pixel_id || !!getCookie('_fbp');
  }

  function whenPageViewReady(send) {
    var done = false;
    var fbpPoll = null;
    function fire() {
      if (done) return;
      done = true;
      if (fbpPoll) clearInterval(fbpPoll);
      try { send(); } catch(e) {}
    }
    function check() {
      if (gaIds.resolved && (document.title || document.readyState !== 'loading') && fbpPronto()) fire();
    }
    onGaIdsResolved(check);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check);
    // Criar cookie nao dispara evento: re-checa o `_fbp` ate ele aparecer (ou o envio).
    if (!fbpPronto()) {
      fbpPoll = setInterval(function() {
        if (!fbpPronto()) return;
        clearInterval(fbpPoll);
        fbpPoll = null;
        check();
      }, 100);
    }
    setTimeout(fire, PAGE_VIEW_MAX_WAIT_MS);
    window.addEventListener('pagehide', fire);
    document.addEventListener('visibilitychange', function() {
      if (document.visibilityState === 'hidden') fire();
    });
  }

  // `extraCustom` (opcional): propriedades custom da ROTA do form_submit
  // (triggers.lead.routes[].custom_data, ex.: {method:'email'} no login). Entram no
  // custom_data e, portanto, tambem no beacon que vai ao Worker.
  //
  // Cada destino de navegador (passos 1, 2 e 4) roda no SEU proprio try. Antes os
  // passos 1-5 dividiam um try so: qualquer excecao de SDK de terceiro abortava o
  // resto — sem GA4 no config, o `gtag` do passo 4 lancava ReferenceError e o
  // beacon do passo 5 nunca saia, e o evento sumia de TODAS as plataformas
  // server-side. O beacon fica fora de qualquer try compartilhado com SDK.
  function fireTrigger(eventName, eventData, extraCustom) {
    var debugOn = __CONFIG__.debug || getUrlParam('debug') === '1';

    // Preparacao — sem ela nao ha o que enviar a ninguem.
    try {
      var event_id = generateEventId();
      var userData = getUserData(eventData);
      var browserData = getBrowserData();
      var customData = evaluateCustomData(__CONFIG__.custom_data || {});
      if (extraCustom) {
        for (var ck in extraCustom) {
          if (extraCustom.hasOwnProperty(ck)) customData[ck] = extraCustom[ck];
        }
      }
      var names = EVENT_NAMES[eventName];
      if (!names) return;
    } catch(e) {
      if (__CONFIG__.debug) console.error('[Tracking] Error in fireTrigger:', e);
      return;
    }

    // 1. Meta Pixel(s) — primario + espelhos (mesmo eventID para dedup browser↔CAPI por pixel)
    try {
      if (names.meta) {
        var metaPixelIds = getMetaPixelIds();
        if (metaPixelIds.length) {
          // Evento custom (ex.: Login) usa trackSingleCustom e leva o custom_data cru:
          // o whitelist do buildMetaEventData existe para os eventos PADRAO, cujos
          // parametros a Meta valida — num custom, ele apagaria as propriedades.
          var metaCustom = !!names.meta_custom;
          var metaEventData = metaCustom ? customData : buildMetaEventData(userData, customData);
          var metaFn = metaCustom ? 'trackSingleCustom' : 'trackSingle';
          for (var mp = 0; mp < metaPixelIds.length; mp++) {
            fbq(metaFn, metaPixelIds[mp], names.meta, metaEventData, {eventID: event_id});
          }
        }
      }
    } catch(e) {
      if (debugOn) console.error('[Tracking] Meta Pixel ' + eventName + ' FAILED:', e);
    }

    // 2. TikTok
    try {
      if (__CONFIG__.tiktok_pixel_id && names.tiktok && typeof ttq !== 'undefined') {
        ttq.track(names.tiktok, buildTikTokEventData(customData), {event_id: event_id});
      }
    } catch(e) {
      if (debugOn) console.error('[Tracking] TikTok ' + eventName + ' FAILED:', e);
    }

    // 3. GA4 — o page_view sai pelo proprio gtag, no config (initGtag); as conversoes
    //    vao server-side pelo Measurement Protocol (collect/event.js → sendGA4Event)

    // 4. Google Ads (web — quando channel === 'web').
    //    OPT-IN POR ROTULO: so dispara se o rotulo daquele evento existir no config.
    //    Sem o guard, um evento sem rotulo montaria `send_to: AW-XXX/undefined` — o
    //    gtag aceita calado e a conversao some. Quem decide QUAIS eventos viram
    //    conversao (e quais sao principais) e o cliente, no painel do Google Ads;
    //    o VT so precisa saber enviar o que estiver configurado.
    //    O `gtag` vem do initGtag(); se ele nao existir (init falhou), pula sem lancar.
    try {
      var gadsLabel = names.gads ? __CONFIG__['google_ads_label_' + names.gads] : '';
      if (__CONFIG__.google_ads_conversion_id && gadsLabel && __CONFIG__.google_ads_channel === 'web') {
        if (typeof window.gtag === 'function') {
          window.gtag('event', 'conversion', {
            send_to: __CONFIG__.google_ads_conversion_id + '/' + gadsLabel,
            value: customData.value || undefined,
            currency: customData.currency || 'BRL'
          });
        } else if (debugOn) {
          console.warn('[Tracking] Google Ads ' + eventName + ' nao enviado: gtag indisponivel');
        }
      }
    } catch(e) {
      if (debugOn) console.error('[Tracking] Google Ads ' + eventName + ' FAILED:', e);
    }

    // 5. sendBeacon ao Worker — alimenta TODAS as plataformas server-side.
    //    O page_view espera o <title>, a identidade do GA4 e, com Meta, o `_fbp` (ver
    //    whenPageViewReady) e rele os dados de navegador na hora do envio. Os eventos
    //    de clique nao esperam nada: saem na hora.
    try {
      if (eventName === 'page_view') {
        whenPageViewReady(function() {
          sendTrackingBeacon(eventName, event_id, userData, getBrowserData(), customData);
        });
      } else {
        sendTrackingBeacon(eventName, event_id, userData, browserData, customData);
      }
    } catch(e) {
      if (__CONFIG__.debug) console.error('[Tracking] Error in fireTrigger beacon:', e);
    }

    // Debug mode
    if (debugOn) {
      console.log('[Tracking] ' + eventName + ' fired - event_id: ' + event_id);
      console.log('[Tracking]   userData:', userData);
      console.log('[Tracking]   browserData:', browserData);
      console.log('[Tracking]   customData:', customData);
    }
  }

  // ============================================================
  // MODULE 5 — Forms (SPEC 2.5)
  // ============================================================

  function extractGenericFormData(form) {
    var email = '';
    var phone = '';
    var name = '';
    var inputs = form.querySelectorAll('input, textarea, select');

    for (var i = 0; i < inputs.length; i++) {
      var input = inputs[i];
      var type = (input.type || '').toLowerCase();
      var inputName = (input.name || '').toLowerCase();
      var val = (input.value || '').trim();
      if (!val) continue;

      if (!email && (type === 'email' || inputName.indexOf('email') !== -1 || inputName.indexOf('e-mail') !== -1)) {
        email = val;
      }
      if (!phone && (type === 'tel' || inputName.indexOf('phone') !== -1 || inputName.indexOf('tel') !== -1 ||
          inputName.indexOf('whatsapp') !== -1 || inputName.indexOf('celular') !== -1 || inputName.indexOf('fone') !== -1)) {
        phone = val;
      }
      if (!name && (inputName.indexOf('name') !== -1 || inputName.indexOf('nome') !== -1) &&
          inputName.indexOf('email') === -1 && type !== 'email') {
        name = val;
      }
    }

    return { email: email, phone: phone, name: name };
  }

  function extractCF7Data(inputs) {
    var email = '';
    var phone = '';
    var name = '';

    for (var i = 0; i < inputs.length; i++) {
      var input = inputs[i];
      var inputName = (input.name || '').toLowerCase();
      var val = (input.value || '').trim();
      if (!val) continue;

      if (!email && (inputName.indexOf('email') !== -1)) email = val;
      if (!phone && (inputName.indexOf('phone') !== -1 || inputName.indexOf('tel') !== -1)) phone = val;
      if (!name && (inputName.indexOf('name') !== -1 || inputName.indexOf('nome') !== -1) && inputName.indexOf('email') === -1) name = val;
    }

    return { email: email, phone: phone, name: name };
  }

  function extractFormData(detail) {
    if (!detail) return { email: '', phone: '', name: '' };
    var form = detail.form || detail;
    if (form instanceof HTMLFormElement) return extractGenericFormData(form);
    return { email: '', phone: '', name: '' };
  }

  function saveUserCookies(formData) {
    var maxAge = 63072000; // 2 anos
    if (formData.email) {
      document.cookie = 'marca_email=' + encodeURIComponent(formData.email) + ';path=/;max-age=' + maxAge + ';SameSite=Lax';
    }
    if (formData.phone) {
      document.cookie = 'marca_phone=' + encodeURIComponent(normalizePhone(formData.phone)) + ';path=/;max-age=' + maxAge + ';SameSite=Lax';
    }
    if (formData.name) {
      document.cookie = 'marca_name=' + encodeURIComponent(formData.name) + ';path=/;max-age=' + maxAge + ';SameSite=Lax';
    }
  }

  // ---- Roteamento do form_submit (`triggers.lead`) ---------------------------
  //
  // Ate aqui o `triggers.lead` do SITE_CONFIG era DECORATIVO: o serve-webjs mandava
  // {type:'form_submit', selectors:{...}} e o client nunca lia nada disso — initForms
  // rodava incondicionalmente e QUALQUER form da pagina virava 'lead'. Num SaaS, onde
  // o script roda dentro do app logado, isso significa login, busca e recuperacao de
  // senha entrando na campanha como cadastro (medido: 210 'lead'/dia misturando tudo).

  function leadTriggerConfig() {
    return (__CONFIG__ && __CONFIG__.triggers && __CONFIG__.triggers.lead) || {};
  }

  // `"lead": {"type": "disabled"}` desliga o evento de verdade. A captura de
  // identidade (cookies marca_* e beacon `identify`) NAO depende deste gate — o
  // vinculo e-mail <-> marca_user/fbp/fbc segue alimentando o user_store para o FDV
  // merge do webhook de compra.
  function leadEnabled() {
    return leadTriggerConfig().type !== 'disabled';
  }

  // Dois gates opcionais, ambos por CSS, aceitos no trigger inteiro OU por rota
  // (o da rota tem precedencia):
  //   form_selector  — casa no proprio <form>  (ex.: "#formCadastro")
  //   field_selector — casa em algum campo DENTRO do form (ex.: "[id$=sobrenome]")
  // O `field_selector` existe porque form de SPA raramente tem id/classe estavel: o
  // que identifica o formulario e o conjunto de campos dele. Combinado com o sufixo
  // do id, o gate sobrevive a troca de prefixo e a mudanca das classes de estilo.
  function leadFormMatches(form, route) {
    try {
      var t = leadTriggerConfig();
      var r = route || {};
      var formSel = r.form_selector || t.form_selector;
      var fieldSel = r.field_selector || t.field_selector;
      if (formSel && !(form && form.matches && form.matches(formSel))) return false;
      if (fieldSel && !(form && form.querySelector && form.querySelector(fieldSel))) return false;
      return true;
    } catch(e) { return true; }
  }

  // Guard unico do evento: o mesmo preenchimento pode chegar por caminhos diferentes
  // quase ao mesmo tempo (submit nativo + sucesso do Elementor + push no dataLayer).
  // Uma janela curta garante um unico evento por preenchimento, venha de onde vier.
  var _leadFiredAt = 0;
  var LEAD_DEDUPE_MS = 15000;
  function fireLeadOnce(formData, source, extraCustom, eventName) {
    if (!leadEnabled()) {
      if (__CONFIG__.debug || getUrlParam('debug') === '1') {
        console.log('[Tracking] form_submit desligado no config (triggers.lead.type=disabled) — origem: ' + (source || '?'));
      }
      return false;
    }
    var now = Date.now();
    if (_leadFiredAt && (now - _leadFiredAt) < LEAD_DEDUPE_MS) {
      if (__CONFIG__.debug || getUrlParam('debug') === '1') {
        console.log('[Tracking] form_submit ignorado (ja disparado ha <' + (LEAD_DEDUPE_MS / 1000) + 's) — origem: ' + (source || '?'));
      }
      return false;
    }
    _leadFiredAt = now;
    fireTrigger(eventName || 'lead', formData, extraCustom);
    return true;
  }

  // Roteamento por SLUG da pagina — `triggers.lead.routes`.
  //
  // Motivo: numa SPA o mesmo componente de formulario serve cadastro e login, com
  // submit identico no DOM. O que separa os dois e a ROTA. Sem essa separacao, o
  // login do assinante que ja existe entra na campanha de aquisicao como conversao.
  //
  // Formato (a primeira rota que casa vence; rota SEM `match` e o default):
  //   "routes": [
  //     { "match": "login",  "event": "login", "custom_data": { "method": "email" } },
  //     { "match": "esqueci-senha|redefinir-senha", "event": "none" },
  //     { "event": "complete_registration" }
  //   ]
  //
  // `match` casa por SUBSTRING no pathname (pipe = OU), entao serve tanto /login
  // quanto /minha-conta/login. `event: "none"` = pagina que nao gera evento nenhum.
  // SEM `routes` no config, o comportamento historico e preservado (evento 'lead').
  function resolveFormRoute() {
    var routes = leadTriggerConfig().routes;
    if (!routes || !routes.length) return { event: 'lead' };
    var path = '';
    try { path = String(window.location.pathname || '').toLowerCase(); } catch(e) {}
    for (var i = 0; i < routes.length; i++) {
      var r = routes[i] || {};
      if (!r.match) return r;
      var pats = String(r.match).toLowerCase().split('|');
      for (var p = 0; p < pats.length; p++) {
        var pat = pats[p].trim();
        if (pat && path.indexOf(pat) !== -1) return r;
      }
    }
    return null;
  }

  // ---- Confirmacao de sucesso do submit (SPA) --------------------------------
  //
  // O submit e apenas a TENTATIVA. Quem decide se a conta foi criada roda depois —
  // parte no client (schema do form), parte no BACK-END (senha fraca recusada pelo
  // provedor de auth, e-mail ja cadastrado, CPF invalido). Disparar no submit conta
  // tentativa RECUSADA como conversao.
  //
  // A saida nao e alcancar a validacao — ela nem sempre esta no browser — e sim
  // esperar o VEREDITO: a requisicao que de fato cria a conta (ou autentica). Com
  // `confirm_success` na rota, o evento fica ARMADO no submit (os dados sao extraidos
  // ali, antes de o form limpar) e so dispara quando essa requisicao responde 2xx.
  // Resposta de erro descarta; silencio ate `timeout_ms` idem. Nunca dispara no escuro.
  //
  //   "confirm_success": { "request_match": "auth/v1/signup", "timeout_ms": 20000 }
  //
  // `request_match` casa por substring na URL e ACEITA QUERY STRING — necessario para
  // separar `token?grant_type=password` (login de verdade) do refresh silencioso de
  // sessao, que bate no MESMO endpoint com outro grant_type.
  var _armedSubmit = null;

  function debugOn() {
    try { return !!(__CONFIG__.debug || getUrlParam('debug') === '1'); } catch(e) { return false; }
  }

  function armSubmitConfirmation(payload, confirm) {
    var ttl = Number(confirm.timeout_ms) || 20000;
    _armedSubmit = {
      payload: payload,
      match: String(confirm.request_match || ''),
      expires: Date.now() + ttl
    };
    if (debugOn()) {
      console.log('[Tracking] ' + payload.event + ' ARMADO — aguardando "' + _armedSubmit.match +
        '" responder 2xx (ate ' + (ttl / 1000) + 's). Nada foi enviado ainda.');
    }
  }

  function submitConfirmationMatches(url) {
    if (!_armedSubmit) return false;
    if (Date.now() > _armedSubmit.expires) {
      if (debugOn()) console.log('[Tracking] ' + _armedSubmit.payload.event + ' DESCARTADO — sem resposta dentro do timeout');
      _armedSubmit = null;
      return false;
    }
    var u = String(url || '');
    var pats = _armedSubmit.match.split('|');
    for (var i = 0; i < pats.length; i++) {
      var p = pats[i].trim();
      if (p && u.indexOf(p) !== -1) return true;
    }
    return false;
  }

  function resolveSubmitConfirmation(ok, status) {
    if (!_armedSubmit) return;
    var armed = _armedSubmit;
    _armedSubmit = null;
    if (!ok) {
      if (debugOn()) console.log('[Tracking] ' + armed.payload.event + ' DESCARTADO — a acao nao foi concluida (HTTP ' + status + ')');
      return;
    }
    if (debugOn()) console.log('[Tracking] ' + armed.payload.event + ' CONFIRMADO (HTTP ' + status + ') — disparando agora');
    fireLeadOnce(armed.payload.data, (armed.payload.source || '') + ':confirmado', armed.payload.custom_data, armed.payload.event);
  }

  // Ponto UNICO por onde todo submit de formulario passa (generico, Elementor, CF7,
  // submit_success): resolve a rota e dispara o evento dela.
  function fireFormSubmitEvent(formData, source, form) {
    var route = resolveFormRoute();
    var evName = route && route.event;
    if (!evName || evName === 'none') {
      if (debugOn()) console.log('[Tracking] form_submit sem evento para esta rota (' + window.location.pathname + ') — origem: ' + (source || '?'));
      return false;
    }
    if (form && !leadFormMatches(form, route)) {
      if (debugOn()) console.log('[Tracking] form_submit ignorado p/ ' + evName + ' (form fora do selector da rota) — cookies salvos');
      return false;
    }
    // Rota com confirmacao: arma e espera o back-end responder (ver bloco acima).
    if (route.confirm_success && route.confirm_success.request_match) {
      armSubmitConfirmation({ event: evName, data: formData, custom_data: route.custom_data, source: source }, route.confirm_success);
      return false;
    }
    return fireLeadOnce(formData, source, route.custom_data, evName);
  }

  function initForms() {
    document.addEventListener('submit_success', function(event) {
      try {
        var formData = extractFormData(event.detail);
        saveUserCookies(formData);
        fireFormSubmitEvent(formData, 'submit_success');
      } catch(e) {}
    });

    document.addEventListener('wpcf7mailsent', function(event) {
      try {
        var inputs = event.detail && event.detail.inputs ? event.detail.inputs : [];
        var formData = extractCF7Data(inputs);
        saveUserCookies(formData);
        fireFormSubmitEvent(formData, 'wpcf7');
      } catch(e) {}
    });

    // Capture Elementor form data on submit (before AJAX clears the fields)
    var _elementorPendingFormData = null;
    document.addEventListener('submit', function(event) {
      try {
        var form = event.target;
        if (!form || form.tagName !== 'FORM') return;
        if (form.classList.contains('elementor-form')) {
          _elementorPendingFormData = extractGenericFormData(form);
          return;
        }
        if (form.classList.contains('wpcf7-form')) return;

        var formData = extractGenericFormData(form);
        saveUserCookies(formData);
        fireFormSubmitEvent(formData, 'submit', form);
      } catch(e) {}
    }, true);

    // Helper to fire lead from Elementor form (deduplicates across methods)
    var _elLeadFired = false;
    function _fireElementorLead() {
      if (_elLeadFired) return;
      _elLeadFired = true;
      setTimeout(function() { _elLeadFired = false; }, 5000);
      // MODULE 7 (Qualification): se o sucesso veio de um form de qualificacao,
      // roteia para o Modulo 7 (QualifiedLead/DisqualifiedLead) em vez de 'lead'.
      if (window.__rtQualPending && typeof window.__rtQualOnSuccess === 'function') {
        try { window.__rtQualOnSuccess(); } catch(e) {}
        return;
      }
      try {
        var fd = _elementorPendingFormData || {};
        _elementorPendingFormData = null;
        saveUserCookies(fd);
        fireFormSubmitEvent(fd, 'elementor');
      } catch(e) {}
    }

    // Method 1: MutationObserver watching for elementor-message-success
    // Catches both newly added nodes AND class/style changes on existing hidden elements
    try {
      if (typeof MutationObserver !== 'undefined') {
        new MutationObserver(function(mutations) {
          for (var m = 0; m < mutations.length; m++) {
            var mut = mutations[m];
            if (mut.type === 'childList') {
              for (var n = 0; n < mut.addedNodes.length; n++) {
                var node = mut.addedNodes[n];
                if (node.nodeType !== 1) continue;
                if ((node.classList && node.classList.contains('elementor-message-success')) ||
                    (node.querySelector && node.querySelector('.elementor-message-success'))) {
                  _fireElementorLead();
                }
              }
            }
            if (mut.type === 'attributes' && mut.target && mut.target.classList &&
                mut.target.classList.contains('elementor-message-success')) {
              _fireElementorLead();
            }
          }
        }).observe(document.body, {
          childList: true, subtree: true,
          attributes: true, attributeFilter: ['class', 'style']
        });
      }
    } catch(eMO) {}

    // Method 2: jQuery ajaxSuccess — fires for all jQuery AJAX calls
    try {
      if (typeof jQuery !== 'undefined') {
        jQuery(document).ajaxSuccess(function(event, xhr, settings) {
          try {
            var data = settings.data || '';
            var dataStr = typeof data === 'string' ? data : (data ? JSON.stringify(data) : '');
            if (dataStr.indexOf('elementor_pro_forms_send_form') !== -1) {
              var resp = xhr.responseJSON || JSON.parse(xhr.responseText);
              if (resp && resp.success) _fireElementorLead();
            }
          } catch(eJq) {}
        });
      }
    } catch(eJqSetup) {}

    // Method 3: XHR prototype intercept — fallback
    try {
      var _xhrOpen = XMLHttpRequest.prototype.open;
      var _xhrSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function(method, url) {
        this._rrUrl = typeof url === 'string' ? url : '';
        return _xhrOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function(data) {
        var xhr = this;
        var dataStr = typeof data === 'string' ? data : '';
        // confirm_success: e esta requisicao que o evento armado esta esperando?
        // 2xx confirma e dispara; qualquer outra resposta (ou erro de rede) descarta.
        try {
          if (submitConfirmationMatches(xhr._rrUrl)) {
            xhr.addEventListener('load', function() { resolveSubmitConfirmation(xhr.status >= 200 && xhr.status < 300, xhr.status); });
            xhr.addEventListener('error', function() { resolveSubmitConfirmation(false, 0); });
          }
        } catch(eConfXhr) {}
        if ((xhr._rrUrl || '').indexOf('admin-ajax.php') !== -1 &&
            dataStr.indexOf('elementor_pro_forms_send_form') !== -1) {
          xhr.addEventListener('load', function() {
            try {
              if (xhr.status === 200) {
                var resp = JSON.parse(xhr.responseText);
                if (resp && resp.success) _fireElementorLead();
              }
            } catch(eXhr) {}
          });
        }
        return _xhrSend.apply(this, arguments);
      };
    } catch(eIntercept) {}

    // Method 4: fetch() intercept — for Elementor versions using REST API
    try {
      var _origFetch = window.fetch;
      window.fetch = function(url, options) {
        var result = _origFetch.apply(this, arguments);
        // confirm_success: aceita string OU objeto Request (SPA moderna usa os dois).
        try {
          var confUrl = typeof url === 'string' ? url : (url && url.url ? url.url : '');
          if (submitConfirmationMatches(confUrl)) {
            result.then(function(resp) { resolveSubmitConfirmation(resp && resp.ok, resp && resp.status); })
                  .catch(function() { resolveSubmitConfirmation(false, 0); });
          }
        } catch(eConfFetch) {}
        try {
          var urlStr = typeof url === 'string' ? url : '';
          var body = options && options.body ? options.body : '';
          var bodyStr = typeof body === 'string' ? body : '';
          if ((urlStr.indexOf('admin-ajax.php') !== -1 || urlStr.indexOf('wp-json') !== -1) &&
              bodyStr.indexOf('elementor_pro_forms_send_form') !== -1) {
            result.then(function(resp) {
              return resp.clone().json().then(function(data) {
                if (data && data.success) _fireElementorLead();
              });
            }).catch(function() {});
          }
        } catch(eFetch) {}
        return result;
      };
    } catch(eFetchSetup) {}
  }

  try { initForms(); } catch(e) {}

  // ============================================================
  // MODULE 5b — Captura progressiva de identidade
  // ============================================================
  // Salva os cookies marca_* conforme o visitante preenche o form e, quando um
  // e-mail valido e digitado, envia o beacon interno `identify` — que SO grava o
  // user_store no Worker (nenhuma plataforma recebe; ver collect/event.js).
  //
  // Isso garante o vinculo e-mail <-> marca_user/fbp/fbc/gclid mesmo quando o submit
  // nativo nao ocorre (checkout proprio, SPA que envia por fetch, abandono). E o que
  // viabiliza o FDV merge por e-mail no Purchase — e, num SaaS, na RENOVACAO, que e
  // 100% server-side e nao passa por navegador nenhum. Num app logado o proprio login
  // faz esse trabalho todo dia, e a linha do user_store se renova (a retencao de 90d
  // nunca vence para assinante ativo).
  //
  // NAO depende do gate `triggers.lead.type` — identidade nao e conversao.
  function initIdentityCapture() {
    var _lastIdentifiedEmail = '';
    document.addEventListener('change', function(e) {
      try {
        var el = e.target;
        if (!el || !el.tagName) return;
        var tag = el.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return;
        var form = el.form || (el.closest ? el.closest('form') : null);
        if (!form) return;
        var fd = extractGenericFormData(form);
        if (!fd.email && !fd.phone && !fd.name) return;
        saveUserCookies(fd);
        var email = (fd.email || '').toLowerCase().trim();
        if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email !== _lastIdentifiedEmail) {
          _lastIdentifiedEmail = email;
          sendTrackingBeacon('identify', generateEventId(), getUserData(fd), getBrowserData(), {});
          if (__CONFIG__.debug || getUrlParam('debug') === '1') {
            console.log('[Tracking] identify beacon enviado (email capturado no form)');
          }
        }
      } catch(err) {}
    }, true);
  }

  try { initIdentityCapture(); } catch(e) {}

  // ============================================================
  // MODULE 7 — Qualification (lead_score multi-step) — aditivo
  // ============================================================
  // So roda onde existe o bloco `qualification` no config E a assinatura do
  // form esta presente. Reaproveita os 4 metodos de deteccao de sucesso do
  // Modulo 5 (via window.__rtQualOnSuccess, chamado por _fireElementorLead).
  // Captura progressiva: o Elementor LIMPA os campos no sucesso, entao lemos
  // as respostas no `change` e no clique de envio (reler no sucesso = vazio).

  function initQualification() {
    var Q = __CONFIG__.qualification;
    if (!Q) return; // roda mesmo sem form_signature (escape hatch VT_qualify/dataLayer)

    var questions = Array.isArray(Q.questions) ? Q.questions : [];
    var contactFields = Q.contact_fields || {};
    var extraFields = Q.extra_fields || {};
    var letterValues = Q.letter_values || {};
    var dqLetter = String(Q.dq_letter || 'X').toUpperCase();
    var resultField = Q.result_field || '';

    // Estado capturado progressivamente
    var answers = {};   // { 'form_fields[q1]': 'A', ... }
    var contact = {};   // { name, email, phone }
    var extras = {};    // { instagram: '...' }
    var resultado = ''; // valor calculado no site (Q.result_field)

    // Conjunto de names que nos interessa capturar
    var WATCHED = {};
    for (var qi = 0; qi < questions.length; qi++) {
      if (questions[qi] && questions[qi].field) WATCHED[questions[qi].field] = 1;
    }
    for (var ck in contactFields) { if (contactFields.hasOwnProperty(ck) && contactFields[ck]) WATCHED[contactFields[ck]] = 1; }
    for (var ek in extraFields) { if (extraFields.hasOwnProperty(ek) && extraFields[ek]) WATCHED[extraFields[ek]] = 1; }
    if (resultField) WATCHED[resultField] = 1;

    // form-qual = form que contem um input cujo name === Q.form_signature.
    // Itera inputs (a pop-up Elementor DUPLICA o <form>; nunca usar querySelector global).
    function isQualForm(form) {
      if (!form || !form.querySelectorAll) return false;
      var inputs = form.querySelectorAll('input, textarea, select');
      for (var i = 0; i < inputs.length; i++) {
        if (inputs[i].name === Q.form_signature) return true;
      }
      return false;
    }

    function storeValue(name, val) {
      for (var i = 0; i < questions.length; i++) {
        if (questions[i] && questions[i].field === name) { answers[name] = val; return; }
      }
      for (var c in contactFields) {
        if (contactFields.hasOwnProperty(c) && contactFields[c] === name) { contact[c] = val; return; }
      }
      for (var e in extraFields) {
        if (extraFields.hasOwnProperty(e) && extraFields[e] === name) { extras[e] = val; return; }
      }
      if (resultField && name === resultField) { resultado = val; return; }
    }

    // Le os valores atuais do form (so os campos vigiados, ignorando vazios)
    function captureFrom(form) {
      if (!form || !form.querySelectorAll) return;
      var inputs = form.querySelectorAll('input, textarea, select');
      for (var i = 0; i < inputs.length; i++) {
        var el = inputs[i];
        var nm = el.name;
        if (!nm || !WATCHED[nm]) continue;
        var type = (el.type || '').toLowerCase();
        if ((type === 'radio' || type === 'checkbox') && !el.checked) continue;
        var val = (el.value || '').trim();
        if (!val) continue;
        storeValue(nm, val);
      }
    }

    // tier = letra cujo letter_value e o mais proximo do score; knockout => dq_letter
    function nearestTier(score, knockout) {
      if (knockout) return dqLetter;
      var best = '', bestDiff = Infinity;
      for (var L in letterValues) {
        if (!letterValues.hasOwnProperty(L)) continue;
        var diff = Math.abs(score - letterValues[L]);
        if (diff < bestDiff) { bestDiff = diff; best = L; }
      }
      return best;
    }

    // resolve o valor cru de uma resposta para a letra do tier.
    // Com `value_map` na pergunta, mapeia "rotulo legivel" -> letra (match exato,
    // depois case-insensitive). Sem value_map (ou sem hit), usa o valor cru em
    // maiuscula — preserva o comportamento legado "value da opcao = letra".
    function resolveLetter(q, raw) {
      var val = String(raw == null ? '' : raw).trim();
      if (!val) return '';
      var map = q && q.value_map;
      if (map) {
        if (map.hasOwnProperty(val)) return String(map[val]).trim().toUpperCase();
        var lower = val.toLowerCase();
        for (var k in map) {
          if (map.hasOwnProperty(k) && k.toLowerCase() === lower) return String(map[k]).trim().toUpperCase();
        }
      }
      return val.toUpperCase();
    }

    // lead_score = Σ(peso × valor_da_letra); knockout por dq_letter => score 0 + desqualifica
    function computeScore() {
      var score = 0;
      var knockout = false;
      for (var i = 0; i < questions.length; i++) {
        var q = questions[i];
        if (!q || !q.field) continue;
        var letter = resolveLetter(q, answers[q.field]);
        if (letter && letter === dqLetter) knockout = true;
        var v = letterValues[letter];
        var w = typeof q.weight === 'number' ? q.weight : (parseFloat(q.weight) || 0);
        if (typeof v === 'number') score += w * v;
      }
      if (knockout) score = 0;
      score = Math.round(score * 10000) / 10000; // evita ruido de ponto flutuante
      return { score: score, qualified: !knockout, tier: nearestTier(score, knockout) };
    }

    // Emite o evento custom para todos os pixels-espelho (mesmo eventID) + beacon.
    // Reusa os helpers do Modulo 3/4 (sem tocar no fireTrigger).
    function emitQual(eventKey, metaName, customData, contactData, qualification) {
      var event_id = generateEventId();
      var userData = getUserData(contactData || {});
      var browserData = getBrowserData();

      // 1. Meta Pixel(s) — primario + espelhos, trackSingleCustom (evento custom, NAO trackSingle)
      try {
        var pixelIds = getMetaPixelIds();
        if (pixelIds.length && typeof fbq !== 'undefined') {
          for (var i = 0; i < pixelIds.length; i++) {
            fbq('trackSingleCustom', pixelIds[i], metaName, customData, { eventID: event_id });
          }
        }
      } catch(e) {}

      // 2. Beacon ao Worker (event = qualified_lead/disqualified_lead → CAPI mapeia + inclui custom_data).
      //    qualification (respostas/extras/resultado) vai em campo dedicado p/ o Sheets gravar.
      sendTrackingBeacon(eventKey, event_id, userData, browserData, customData, qualification);

      if (__CONFIG__.debug || getUrlParam('debug') === '1') {
        console.log('[Tracking] ' + eventKey + ' fired - event_id: ' + event_id, customData);
      }
    }

    // Calcula o resultado e emite QualifiedLead/DisqualifiedLead. Compartilhado
    // pela auto-deteccao Elementor (__rtQualOnSuccess) e pelo escape hatch
    // builder-agnostic (VT_qualify). Dedup local: VT_qualify pode ser chamado
    // mais de uma vez; a janela de 5s espelha o guard _elLeadFired do Modulo 5.
    var _qualEmitted = false;
    function fireQualResult() {
      if (_qualEmitted) return;
      // Recomendacao (especialista Meta Ads): so disparar com as respostas
      // qualificatorias coletadas E ao menos o e-mail do contato. Sem e-mail o
      // match no Meta e a linha do Sheets ficam fracos. NAO marca _qualEmitted:
      // permite re-tentar quando o e-mail chegar (captura progressiva / VT_qualify).
      if (!contact.email) {
        if (__CONFIG__.debug || getUrlParam('debug') === '1') {
          console.log('[Tracking] Qualification: aguardando e-mail do contato — nao disparado ainda');
        }
        return;
      }
      _qualEmitted = true;
      setTimeout(function() { _qualEmitted = false; }, 5000);
      window.__rtQualPending = false;
      saveUserCookies(contact);
      var r = computeScore();
      var customData = { lead_score: r.score, lead_tier: r.tier };
      // Payload de qualificacao p/ o Sheets (respostas por field, extras, resultado).
      var qualification = { answers: answers, extras: extras, resultado: resultado };

      // 1. lead PRIMEIRO (apos a coleta de contato): evento Lead no Meta/plataformas
      //    e cria a linha no Sheets (append) com o contato — antes do upsert da qualificacao.
      fireTrigger('lead', contact);

      // 2. QualifiedLead/DisqualifiedLead logo depois, com um pequeno atraso para a
      //    linha do lead chegar ao Sheets antes do upsert por user_id completa-la.
      var key = r.qualified ? 'qualified_lead' : 'disqualified_lead';
      var metaName = r.qualified ? 'QualifiedLead' : 'DisqualifiedLead';
      setTimeout(function() {
        emitQual(key, metaName, customData, contact, qualification);
      }, 1000);
    }

    // casa uma resposta externa a uma pergunta por `id` (amigavel p/
    // snippet) ou pelo `field` (mesma chave da auto-deteccao Elementor).
    function findQuestion(key) {
      for (var i = 0; i < questions.length; i++) {
        var q = questions[i];
        if (!q) continue;
        if ((q.id != null && String(q.id) === String(key)) || q.field === key) return q;
      }
      return null;
    }

    // ingestao builder-agnostic. O snippet so entrega dados crus
    // (answers/contact/extras/resultado); o calculo continua no nosso codigo.
    // Merge (nao substitui), p/ aceitar chamada unica ou progressiva.
    function ingestExternal(data) {
      if (!data) return;
      var a = data.answers;
      if (a) {
        for (var key in a) {
          if (!a.hasOwnProperty(key)) continue;
          var q = findQuestion(key);
          if (q) answers[q.field] = a[key];
        }
      }
      var c = data.contact;
      if (c) { for (var ck in c) { if (c.hasOwnProperty(ck)) contact[ck] = c[ck]; } }
      var ex = data.extras;
      if (ex) { for (var ek in ex) { if (ex.hasOwnProperty(ek)) extras[ek] = ex[ek]; } }
      if (data.resultado != null) resultado = data.resultado;
      else if (data.result != null) resultado = data.result;
    }

    // Escape hatch builder-agnostic (InLead/GreatPages/Wix/HTML puro). Sempre
    // exposto quando ha bloco `qualification`, independente de form_signature.
    window.VT_qualify = function(data) {
      try {
        ingestExternal(data);
        fireQualResult();
      } catch(e) {
        if (__CONFIG__.debug) console.error('[Tracking] VT_qualify error:', e);
      }
    };

    // listener de dataLayer (OPT-IN). So liga quando Q.datalayer_event
    // esta definido. Encaminha pushes { event: <nome>, answers, contact, ... }
    // p/ VT_qualify. Nao colide com gtag (que empilha Arguments, sem `.event`).
    if (Q.datalayer_event) {
      try {
        var DL_EVENT = String(Q.datalayer_event);
        window.dataLayer = window.dataLayer || [];
        var _fromDataLayer = function(o) {
          if (o && o.event === DL_EVENT) { try { window.VT_qualify(o); } catch(eF) {} }
        };
        for (var di = 0; di < window.dataLayer.length; di++) { _fromDataLayer(window.dataLayer[di]); }
        var _dlPush = window.dataLayer.push;
        window.dataLayer.push = function() {
          for (var ai = 0; ai < arguments.length; ai++) { _fromDataLayer(arguments[ai]); }
          return _dlPush.apply(this, arguments);
        };
      } catch(eDL) {}
    }

    // Auto-deteccao Elementor (caminho zero-config): so quando ha form_signature.
    if (Q.form_signature) {
      // Chamado pelo Modulo 5 (_fireElementorLead) quando o form-qual teve sucesso
      window.__rtQualOnSuccess = function() {
        try { fireQualResult(); }
        catch(e) { if (__CONFIG__.debug) console.error('[Tracking] Qualification error:', e); }
      };

      // Captura progressiva no change (cada resposta)
      document.addEventListener('change', function(e) {
        try {
          var form = e.target && e.target.closest ? e.target.closest('form') : null;
          if (!form || !isQualForm(form)) return;
          window.__rtHasQualForm = true;
          captureFrom(form);
        } catch(err) {}
      }, true);

      // Captura + roteamento no submit nativo
      document.addEventListener('submit', function(e) {
        try {
          var form = e.target;
          if (!form || form.tagName !== 'FORM') return;
          var isQual = isQualForm(form);
          window.__rtQualPending = isQual; // reseta p/ false em forms normais
          if (isQual) { window.__rtHasQualForm = true; captureFrom(form); }
        } catch(err) {}
      }, true);

      // Botao de envio do multi-step (o passo final nem sempre emite submit nativo)
      document.addEventListener('click', function(e) {
        try {
          var btn = e.target && e.target.closest ? e.target.closest('button, [type="submit"], .elementor-button') : null;
          if (!btn) return;
          var form = btn.closest ? btn.closest('form') : null;
          if (!form || !isQualForm(form)) return;
          window.__rtHasQualForm = true;
          window.__rtQualPending = true;
          captureFrom(form);
        } catch(err) {}
      }, true);
    }
  }

  try { initQualification(); } catch(e) {}

  // ============================================================
  // MODULE 6 — Geolocation (server-side via request.cf)
  // ============================================================
  // Geo é coletado automaticamente pelo Worker via request.cf
  // (country, city, region, postalCode) — sem chamada de API externa.
  try { fireTrigger('page_view', {}); } catch(e) {}

})();
