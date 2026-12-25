import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import * as path from "path";
import { excalidrawFonts } from "./excalidraw-fonts-plugin";

const envPath = path.resolve(process.cwd(), "..", "..");

export default defineConfig(({ mode }) => {
  const {
    APP_URL,
    FILE_UPLOAD_SIZE_LIMIT,
    FILE_IMPORT_SIZE_LIMIT,
    DRAWIO_URL,
    CLOUD,
    SUBDOMAIN_HOST,
    COLLAB_URL,
    BILLING_TRIAL_DAYS,
    AI_VECTOR_DRIVER,
    BETA_PUBLIC_SPACES,
    BETA_BASE_FORMS,
    UNSPLASH_ACCESS_KEY,
    DISABLE_LINK_PREVIEWS,
  } = loadEnv(mode, envPath, "");

  return {
    define: {
      "process.env": {
        APP_URL,
        FILE_UPLOAD_SIZE_LIMIT,
        FILE_IMPORT_SIZE_LIMIT,
        DRAWIO_URL,
        CLOUD,
        SUBDOMAIN_HOST,
        COLLAB_URL,
        BILLING_TRIAL_DAYS,
        AI_VECTOR_DRIVER,
        BETA_PUBLIC_SPACES,
        BETA_BASE_FORMS,
        UNSPLASH_ENABLED: UNSPLASH_ACCESS_KEY?.trim() ? "true" : undefined,
        DISABLE_LINK_PREVIEWS,
      },
      APP_VERSION: JSON.stringify(process.env.npm_package_version),
    },
    plugins: [react(), excalidrawFonts()],
    build: {
      rolldownOptions: {
        output: {
          advancedChunks: {
            groups: [
              {
                name: "vendor-mantine",
                test: /[\\/]node_modules[\\/]@mantine[\\/](?!schedule[\\/])/,
              },
            ],
          },
        },
      },
    },
    resolve: {
      // Must come before the general "@" alias
      alias: [
        { find: /^@\/ee\//, replacement: "/src/libredoc/" },
        { find: "@", replacement: "/src" },
      ],
    },
    // the dep scanner skips worker entries, so their deps would trigger a full reload on first use
    optimizeDeps: {
      include: ["papaparse"],
    },
    server: {
      proxy: {
        "/api": {
          target: APP_URL,
          changeOrigin: false,
        },
        "/socket.io": {
          target: APP_URL,
          ws: true,
          rewriteWsOrigin: true,
        },
        "/collab": {
          target: APP_URL,
          ws: true,
          rewriteWsOrigin: true,
        },
      },
    },
  };
});
