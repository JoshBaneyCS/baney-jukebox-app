import { z } from 'zod';

/**
 * Central, validated configuration. Loaded once at boot. The process exits
 * non-zero (loud failure) if a required value is missing in production.
 *
 * Secrets (Spotify, OIDC client secret, session secret, DB url) come from the
 * SealedSecrets in Kubernetes; non-secret values from the ConfigMap. Locally
 * everything comes from .env (see .env.example).
 */

const csv = (v: string | undefined): string[] =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const bool = (v: string | undefined, dflt = false): boolean => {
  if (v === undefined || v === '') return dflt;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
};

const Schema = z.object({
  NODE_ENV: z.string().default('development'),
  LOG_LEVEL: z.string().default('info'),
  PORT: z.coerce.number().int().positive().default(8080),

  EVENT_NAME: z.string().default('Baney 60th 4th of July'),
  EVENT_FULL_NAME: z.string().default('Baney Family 60th Annual 4th of July'),

  GUEST_DOMAIN: z.string().default('music.baney'),
  PUBLIC_DOMAIN: z.string().default('music.apps.baneynet.net'),
  ADMIN_DOMAIN: z.string().default('music-admin.apps.baneynet.net'),

  GUEST_SUBNETS: z.string().default('10.36.110.0/23'),
  ADMIN_SUBNETS: z.string().default('10.36.0.0/24,100.64.0.0/10'),
  TRUSTED_PROXY_SUBNETS: z.string().default('127.0.0.1/32,::1/128'),

  ALLOW_EXPLICIT: z.string().optional(),
  REQUIRE_MUSIC_TOS: z.string().optional(),
  DEV_ADMIN_BYPASS: z.string().optional(),
  // When false, admin requires only Keycloak OIDC (no source-subnet gate). Use
  // when the ingress/proxy chain can't preserve the real client IP and the
  // firewall is the network-level control. Defaults true.
  ADMIN_REQUIRE_SUBNET: z.string().optional(),
  // When true, guest requests are auto-approved and added straight to the
  // Spotify queue (no admin moderation step). Defaults false.
  AUTO_APPROVE_REQUESTS: z.string().optional(),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  SPOTIFY_CLIENT_ID: z.string().min(1, 'SPOTIFY_CLIENT_ID is required'),
  SPOTIFY_CLIENT_SECRET: z.string().min(1, 'SPOTIFY_CLIENT_SECRET is required'),
  SPOTIFY_REFRESH_TOKEN: z.string().min(1, 'SPOTIFY_REFRESH_TOKEN is required'),
  SPOTIFY_REDIRECT_URI: z.string().default('http://localhost:8080/spotify/callback'),
  SPOTIFY_MARKET: z.string().default('US'),
  SPOTIFY_DEVICE_ID: z.string().optional(),
  SPOTIFY_FALLBACK_PLAYLIST_ID: z.string().optional(),

  OIDC_ISSUER_URL: z.string().default('https://auth.baneynet.net/realms/baneynet'),
  OIDC_CLIENT_ID: z.string().default('baney-family-jukebox'),
  OIDC_CLIENT_SECRET: z.string().optional(),
  OIDC_ADMIN_GROUP: z.string().default('jukebox-admins'),
  OIDC_REDIRECT_URI: z.string().default('http://localhost:8080/auth/callback'),

  SESSION_SECRET: z
    .string()
    .min(32, 'SESSION_SECRET must be at least 32 characters'),
});

function load() {
  const parsed = Schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    // eslint-disable-next-line no-console
    console.error(`\nFATAL: invalid/missing configuration:\n${issues}\n`);
    process.exit(1);
  }
  const e = parsed.data;
  const isProd = e.NODE_ENV === 'production';

  const devAdminBypass = bool(e.DEV_ADMIN_BYPASS, false) && !isProd;
  // OIDC client secret is required unless the dev bypass is on.
  if (!devAdminBypass && !e.OIDC_CLIENT_SECRET) {
    // eslint-disable-next-line no-console
    console.error(
      '\nFATAL: OIDC_CLIENT_SECRET is required (or set DEV_ADMIN_BYPASS=true in dev).\n',
    );
    process.exit(1);
  }

  return {
    nodeEnv: e.NODE_ENV,
    isProd,
    logLevel: e.LOG_LEVEL,
    port: e.PORT,

    event: {
      name: e.EVENT_NAME,
      fullName: e.EVENT_FULL_NAME,
    },

    domains: {
      guest: e.GUEST_DOMAIN.toLowerCase(),
      public: e.PUBLIC_DOMAIN.toLowerCase(),
      admin: e.ADMIN_DOMAIN.toLowerCase(),
    },

    net: {
      guestSubnets: csv(e.GUEST_SUBNETS),
      adminSubnets: csv(e.ADMIN_SUBNETS),
      trustedProxySubnets: csv(e.TRUSTED_PROXY_SUBNETS),
    },

    allowExplicit: bool(e.ALLOW_EXPLICIT, false),
    requireMusicTos: bool(e.REQUIRE_MUSIC_TOS, true),
    adminRequireSubnet: bool(e.ADMIN_REQUIRE_SUBNET, true),
    autoApprove: bool(e.AUTO_APPROVE_REQUESTS, false),
    devAdminBypass,

    databaseUrl: e.DATABASE_URL,

    spotify: {
      clientId: e.SPOTIFY_CLIENT_ID,
      clientSecret: e.SPOTIFY_CLIENT_SECRET,
      refreshToken: e.SPOTIFY_REFRESH_TOKEN,
      redirectUri: e.SPOTIFY_REDIRECT_URI,
      market: e.SPOTIFY_MARKET,
      deviceId: e.SPOTIFY_DEVICE_ID || undefined,
      fallbackPlaylistId: e.SPOTIFY_FALLBACK_PLAYLIST_ID || undefined,
    },

    oidc: {
      issuerUrl: e.OIDC_ISSUER_URL.replace(/\/$/, ''),
      clientId: e.OIDC_CLIENT_ID,
      clientSecret: e.OIDC_CLIENT_SECRET ?? '',
      adminGroup: e.OIDC_ADMIN_GROUP,
      redirectUri: e.OIDC_REDIRECT_URI,
    },

    sessionSecret: e.SESSION_SECRET,
  };
}

export type Config = ReturnType<typeof load>;

let cached: Config | null = null;
export function getConfig(): Config {
  if (!cached) cached = load();
  return cached;
}
