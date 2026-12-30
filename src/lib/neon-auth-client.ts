import { createAuthClient } from "@neon/auth";
import { BetterAuthReactAdapter } from "@neon/auth/react/adapters";

const authBaseUrl =
  process.env.NEXT_PUBLIC_NEON_AUTH_BASE_URL ??
  "https://ep-weathered-feather-brg5yn0k.neonauth.c-6.ap-southeast-1.aws.neon.tech/frameforge/auth";

export const authClient = createAuthClient(authBaseUrl, {
  adapter: BetterAuthReactAdapter({
    fetchOptions: { credentials: "include" },
  }),
});
