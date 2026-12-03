import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const upstreamHost = "mail.getcell411.com";
const port = Number(process.env.PORT || 35481);
const types = {
  ".html": "text/html; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

function sendFile(res, filePath) {
  const body = fs.readFileSync(filePath);
  res.writeHead(200, { "Content-Type": types[path.extname(filePath)] || "application/octet-stream" });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  if (url.pathname.startsWith("/parse/")) {
    const headers = { ...req.headers, host: upstreamHost };
    delete headers["accept-encoding"];
    const upstream = https.request({
      hostname: upstreamHost,
      port: 443,
      method: req.method,
      path: `${url.pathname}${url.search}`,
      headers,
    }, (upstreamResponse) => {
      res.writeHead(upstreamResponse.statusCode || 502, upstreamResponse.headers);
      upstreamResponse.pipe(res);
    });
    upstream.on("error", (error) => {
      res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(error.message);
    });
    req.pipe(upstream);
    return;
  }
  const relative = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
  const filePath = path.resolve(root, relative);
  if (!filePath.startsWith(root + path.sep) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("not found");
    return;
  }
  sendFile(res, filePath);
});

server.on("upgrade", (req, socket, head) => {
  if (!req.url?.startsWith("/parse/")) {
    socket.destroy();
    return;
  }
  const headers = { ...req.headers, host: upstreamHost };
  const upstream = https.request({
    hostname: upstreamHost,
    port: 443,
    method: "GET",
    path: req.url,
    headers,
  });
  upstream.on("upgrade", (upstreamResponse, upstreamSocket, upstreamHead) => {
    const lines = [`HTTP/1.1 ${upstreamResponse.statusCode} ${upstreamResponse.statusMessage}`];
    for (const [key, value] of Object.entries(upstreamResponse.headers)) {
      const values = Array.isArray(value) ? value : [value];
      for (const item of values) if (item != null) lines.push(`${key}: ${item}`);
    }
    socket.write(`${lines.join("\r\n")}\r\n\r\n`);
    if (upstreamHead?.length) socket.write(upstreamHead);
    if (head?.length) upstreamSocket.write(head);
    upstreamSocket.pipe(socket);
    socket.pipe(upstreamSocket);
  });
  upstream.on("error", () => socket.destroy());
  upstream.end();
});

server.listen(port, "127.0.0.1", () => {
  console.log(`cell411 web http://127.0.0.1:${port}/`);
});
