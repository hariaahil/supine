import { resolve } from "node:path";
import { defineConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  define: {
    "process.env.NEXT_PUBLIC_NEON_AUTH_BASE_URL": JSON.stringify(
      "https://ep-weathered-feather-brg5yn0k.neonauth.c-6.ap-southeast-1.aws.neon.tech/frameforge/auth",
    ),
  },
  resolve: {
    alias: {
      "@/lib/neon-db": resolve(process.cwd(), "src/lib/neon-db.cloudflare.ts"),
    },
  },
  plugins: [
    vinext(),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
});
