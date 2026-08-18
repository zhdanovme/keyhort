import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, resolve, sep } from "node:path";
import { once } from "node:events";

const contentTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

export class StaticWebServer {
  readonly origin: string;

  private constructor(
    private readonly server: Server,
    port: number,
  ) {
    this.origin = `http://127.0.0.1:${port}`;
  }

  static async start(root: string): Promise<StaticWebServer> {
    root = resolve(root);
    const server = createServer((request, response) => {
      const pathname = new URL(request.url ?? "/", "http://static.invalid")
        .pathname;
      let decoded: string;
      try {
        decoded = decodeURIComponent(pathname);
      } catch {
        response.writeHead(400).end();
        return;
      }
      const path = resolve(
        root,
        decoded === "/" ? "index.html" : `.${decoded}`,
      );
      if (path !== root && !path.startsWith(`${root}${sep}`)) {
        response.writeHead(403).end();
        return;
      }
      if (!existsSync(path) || !statSync(path).isFile()) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, {
        "Content-Type":
          contentTypes[extname(path)] ?? "application/octet-stream",
        "Cache-Control": "no-store",
      });
      createReadStream(path).pipe(response);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") {
      server.close();
      throw new Error("missing static server address");
    }
    return new StaticWebServer(server, address.port);
  }

  async stop(): Promise<void> {
    if (!this.server.listening) return;
    const closed = once(this.server, "close");
    this.server.close();
    await closed;
  }
}
