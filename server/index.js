import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLIENT_DIR = path.join(ROOT, "client");
const PORT = Number.parseInt(process.env.PORT ?? "3000", 10);

const CONTENT_TYPES = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"]
]);

function sendJson(response, status, data) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(JSON.stringify(data));
}

async function serveClient(pathname, response) {
  const requestedPath = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.resolve(CLIENT_DIR, "." + requestedPath);

  if (!filePath.startsWith(CLIENT_DIR + path.sep) && filePath !== path.join(CLIENT_DIR, "index.html")) {
    sendJson(response, 403, { error: "Accès refusé." });
    return;
  }

  try {
    const content = await readFile(filePath);
    const extension = path.extname(filePath).toLowerCase();
    response.writeHead(200, {
      "Content-Type": CONTENT_TYPES.get(extension) ?? "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin"
    });
    response.end(content);
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "EISDIR") {
      sendJson(response, 404, { error: "Fichier introuvable." });
      return;
    }
    sendJson(response, 500, { error: "Erreur interne du serveur." });
  }
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost");

  if (request.method !== "GET" && request.method !== "HEAD") {
    sendJson(response, 405, { error: "Méthode non autorisée." });
    return;
  }

  if (url.pathname === "/health") {
    sendJson(response, 200, {
      status: "ok",
      project: "CAT KILLEUR",
      stage: "base-technique",
      gameplayReady: false
    });
    return;
  }

  await serveClient(decodeURIComponent(url.pathname), response);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`CAT KILLEUR — serveur disponible sur le port ${PORT}`);
});
