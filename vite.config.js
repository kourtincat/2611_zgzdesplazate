import { defineConfig } from "vite";
import { handleApi } from "./server/api.mjs";

const api = () => ({
  name: "local-api",
  configureServer(server) { server.middlewares.use(handleApi); },
  configurePreviewServer(server) { server.middlewares.use(handleApi); },
});

// Versión = fecha de despliegue y número de despliegue de ese día (AAMMDD.N): la pone deploy/update.sh en APP_VERSION.
// En local, «dev». Se ve bajo «by kourtin» en el inicio y en información (en la pantalla de carga, no).
const APP_VERSION = process.env.APP_VERSION || "dev";

export default defineConfig(async ({ mode }) => {
  const plugins = [api()];
  // `npm run dev:mobile`: HTTPS autofirmado para que la geolocalización funcione desde el móvil en la red local.
  if (mode === "mobile") plugins.push((await import("@vitejs/plugin-basic-ssl")).default());
  return {
    plugins,
    server: { host: true },
    build: { target: "es2022" },
    define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  };
});
