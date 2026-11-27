// Versao da Graph API da Meta usada em TODA chamada do VT (CAPI e /debug).
// Um unico lugar: quando a Meta aposentar a versao, troca-se so esta linha.
// v25.0 vale ate 29/07/2028 (tabela oficial de versoes da Graph API). A v21.0, usada ate a 1.9.3,
// vencia em 21/01/2027. Nao colocar a versao em URL solta em outro arquivo.
export const META_GRAPH_VERSION = 'v25.0';
export const META_GRAPH_BASE = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
