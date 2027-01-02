import type { AppSecret } from "../services/appSecret";

/** A browser takes over nobody, so it keeps no secret. */
export const appSecret: AppSecret | null = null;
