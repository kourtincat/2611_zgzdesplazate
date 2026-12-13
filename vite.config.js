import { defineConfig } from "vite";
import { handleApi } from "./server/api.mjs";

const api = () => ({
  name: "local-api",
  configureServer(server) { server.middlewares.use(handleApi); },
  configurePreviewServer(server) { server.middlewares.use(handleApi); },
});

// Versión = fecha de despliegue y número de despliegue de ese día (AAMMDD.N): la pone deploy/update.sh en APP_VERSION.
// En local, «dev». Se ve bajo «by kourtin» (inicio, información y pantalla de carga).
const APP_VERSION = process.env.APP_VERSION || "dev";
const version = () => ({ name: "app-version", transformIndexHtml: (html) => html.replaceAll("%APP_VERSION%", APP_VERSION) });

export default defineConfig(async ({ mode }) => {
  const plugins = [api(), version()];
  // `npm run dev:mobile`: HTTPS autofirmado para que la geolocalización funcione desde el móvil en la red local.
  if (mode === "mobile") plugins.push((await import("@vitejs/plugin-basic-ssl")).default());
  return {
    plugins,
    server: { host: true },
    build: { target: "es2022" },
    define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  };
});
