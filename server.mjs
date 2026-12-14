import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import ssr from "./dist/server/server.js";

// O bundle do TanStack Start exporta um objeto { fetch }, não uma função.
const serverHandler = typeof ssr === "function" ? ssr : ssr.fetch.bind(ssr);

const PORT = Number(process.env.PORT || 3000);
const API_TARGET = process.env.VITE_API_URL || "http://backend:8000";
const CLIENT_DIR = new URL("./dist/client/", import.meta.url).pathname;

// IPs exatos do proxy TLS que podem enviar X-Forwarded-For/Proto. Vazio =
// cliente direto: o cabeçalho é substituído pelo IP real da conexão, para
// ninguém forjar o IP e escapar do rate limiting do backend.
const TRUSTED_PROXY_IPS = new Set(
  (process.env.TRUSTED_PROXY_IPS || "")
    .split(",")
    .map((ip) => ip.trim().replace(/^::ffff:/, ""))
    .filter(Boolean),
);

function remoteAddress(req) {
  return (req.socket.remoteAddress || "").replace(/^::ffff:/, "");
}

const MIME = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".map": "application/json",
};

// O handler SSR não serve o build do cliente: os assets de dist/client
// precisam ser entregues antes de cair no render.
function serveStatic(pathname, res) {
  const rel = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, "");
  const file = join(CLIENT_DIR, rel);
  if (!file.startsWith(CLIENT_DIR)) return false;

  let stat;
  try {
    stat = statSync(file);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;

  res.writeHead(200, {
    "content-type": MIME[extname(file)] ?? "application/octet-stream",
    "content-length": stat.size,
    "cache-control": rel.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache",
  });
  createReadStream(file).pipe(res);
  return true;
}

function normalizeHeaders(headers) {
  return Object.fromEntries(
    Object.entries(headers)
      .filter(([, v]) => v != null)
      .map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : String(v)]),
  );
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);

  if (url.pathname.startsWith("/api/")) {
    try {
      const headers = normalizeHeaders(req.headers);
      const remote = remoteAddress(req);
      const host = req.headers.host || "localhost";

      if (TRUSTED_PROXY_IPS.has(remote)) {
        // Proxy TLS confiável: preserva o X-Forwarded-* que ele definiu.
        // Sem XFF, usa o endereço do proxy para o backend não ficar sem IP.
        headers["x-forwarded-for"] = headers["x-forwarded-for"] || remote;
        const proto = (headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
        headers["x-forwarded-proto"] = proto === "https" ? "https" : "http";
        headers["x-forwarded-host"] = headers["x-forwarded-host"] || host;
      } else {
        // Cliente direto: descarta X-Forwarded-* forjado. O backend confia
        // apenas neste container, então o IP real é o da conexão.
        headers["x-forwarded-for"] = remote;
        headers["x-forwarded-proto"] = req.socket.encrypted ? "https" : "http";
        headers["x-forwarded-host"] = host;
      }

      const upstream = await fetch(API_TARGET + url.pathname + url.search, {
        method: req.method,
        headers,
        body: ["GET", "HEAD"].includes(req.method) ? undefined : req,
        redirect: "manual",
      });
      // O Headers do Node combina múltiplos Set-Cookie numa string; usar
      // getSetCookie() preserva auth_token e csrf_token separados. Sem isso,
      // o navegador perde o cookie httpOnly atrás do proxy.
      const responseHeaders = Object.fromEntries(upstream.headers);
      const setCookies = typeof upstream.headers.getSetCookie === "function"
        ? upstream.headers.getSetCookie()
        : [];
      if (setCookies.length > 0) {
        responseHeaders["set-cookie"] = setCookies;
      }
      res.writeHead(upstream.status, responseHeaders);
      res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      res.writeHead(502, { "content-type": "text/plain" });
      res.end("Bad Gateway");
    }
    return;
  }

  if (req.method === "GET" && serveStatic(url.pathname, res)) {
    return;
  }

  try {
    const request = new Request(url, {
      method: req.method,
      headers: normalizeHeaders(req.headers),
      body: ["GET", "HEAD"].includes(req.method) ? undefined : req,
    });
    const response = await serverHandler(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error(error);
    res.writeHead(500, { "content-type": "text/plain" });
    res.end("Internal Server Error");
  }
});

server.listen(PORT, () => console.log(`InterlinkedLog frontend em :${PORT}`));
