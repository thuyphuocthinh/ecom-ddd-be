import { registerAs, type ConfigType } from '@nestjs/config';

/** Settings about the application itself, parsed once at boot. */
export const appConfig = registerAs('app', () => ({
  /** The shop's name, shown in emails. */
  name: process.env.APP_NAME?.trim() || 'Ecom',
  /** Public Storefront base URL, used for CTA links and asset URLs in customer emails. */
  storefrontUrl:
    process.env.STOREFRONT_URL?.trim() ||
    process.env.OAUTH_FRONTEND_URL?.trim() ||
    undefined,
}));

export type AppConfig = ConfigType<typeof appConfig>;
