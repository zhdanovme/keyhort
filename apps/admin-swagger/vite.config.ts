import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";

const specificationPath = fileURLToPath(
  new URL("../../packages/openapi/vault.yaml", import.meta.url),
);

export default defineConfig({
  plugins: [
    {
      name: "keyhort-vault-openapi",
      configureServer(server) {
        server.middlewares.use("/vault.yaml", (_request, response) => {
          response.setHeader("Content-Type", "application/yaml; charset=utf-8");
          response.end(readFileSync(specificationPath));
        });
      },
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "vault.yaml",
          source: readFileSync(specificationPath, "utf8"),
        });
      },
    },
  ],
  build: {
    // Swagger UI is intentionally a single optional documentation bundle.
    chunkSizeWarningLimit: 1600,
  },
  server: {
    fs: {
      allow: ["../.."],
    },
  },
});
