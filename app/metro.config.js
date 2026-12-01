// Metro com um "atalho" para o servidor do Treino.
// Tudo que chega em /treino-servidor/... é repassado para o servidor local (porta 3333).
// Assim, no modo internet (expo start --tunnel), o túnel do Expo leva o celular ao app E ao servidor:
// funciona no Wi-Fi e no 4G/5G com um túnel só.
const http = require("http");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
const PREFIX = "/treino-servidor";
const TARGET_PORT = Number(process.env.TREINO_SERVER_PORT || 3333);

const previous = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (metroMiddleware, server) => {
  const inner = previous ? previous(metroMiddleware, server) : metroMiddleware;
  return (req, res, next) => {
    if (!req.url || !(req.url === PREFIX || req.url.startsWith(PREFIX + "/"))) return inner(req, res, next);
    const headers = { ...req.headers, host: `localhost:${TARGET_PORT}` };
    const upstream = http.request(
      { host: "127.0.0.1", port: TARGET_PORT, method: req.method, path: req.url.slice(PREFIX.length) || "/", headers },
      (up) => { res.writeHead(up.statusCode || 502, up.headers); up.pipe(res); },
    );
    upstream.on("error", () => {
      if (res.headersSent) return res.destroy();
      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Servidor do Treino não está rodando no PC (porta " + TARGET_PORT + ")." }));
    });
    req.pipe(upstream);
  };
};

module.exports = config;
