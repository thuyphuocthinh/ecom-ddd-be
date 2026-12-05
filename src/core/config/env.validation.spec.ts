import { describe, it, expect } from 'vitest';
import { validateEnv } from './env.validation.js';

const VALID = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  // The payment gateway defaults to the fake one, which needs a key to sign its webhooks
  PAYMENT_FAKE_WEBHOOK_SECRET: 'fake-webhook-secret-0001',
};

describe('validateEnv', () => {
  it('passes through a valid config unchanged', () => {
    const config = { ...VALID, PORT: '3000' };
    expect(validateEnv(config)).toBe(config);
  });

  it('throws when DATABASE_URL is missing', () => {
    expect(() =>
      validateEnv({ JWT_ACCESS_SECRET: VALID.JWT_ACCESS_SECRET }),
    ).toThrow(/DATABASE_URL/);
  });

  it('throws when DATABASE_URL is not a postgres connection string', () => {
    expect(() =>
      validateEnv({ ...VALID, DATABASE_URL: 'mysql://user:pass@localhost/db' }),
    ).toThrow(/DATABASE_URL/);
  });

  it('throws when PORT is not a valid port number', () => {
    expect(() => validateEnv({ ...VALID, PORT: 'not-a-number' })).toThrow(
      /PORT/,
    );
  });

  describe('EMAIL_PROVIDER', () => {
    it('defaults to the log adapter outside production', () => {
      expect(() => validateEnv({ ...VALID })).not.toThrow();
      expect(() =>
        validateEnv({ ...VALID, NODE_ENV: 'development' }),
      ).not.toThrow();
    });

    it('rejects an unknown provider', () => {
      expect(() =>
        validateEnv({ ...VALID, EMAIL_PROVIDER: 'carrier-pigeon' }),
      ).toThrow(/EMAIL_PROVIDER/);
    });

    it('refuses the log adapter in production, whether chosen or defaulted (it prints one-time codes)', () => {
      expect(() =>
        validateEnv({
          ...VALID,
          NODE_ENV: 'production',
          EMAIL_PROVIDER: 'log',
        }),
      ).toThrow(/EMAIL_PROVIDER=log/);
      expect(() => validateEnv({ ...VALID, NODE_ENV: 'production' })).toThrow(
        /EMAIL_PROVIDER=log/,
      );
    });
  });

  describe('EMAIL_PROVIDER=smtp', () => {
    const SMTP = {
      ...VALID,
      EMAIL_PROVIDER: 'smtp',
      SMTP_HOST: 'smtp.example.com',
      EMAIL_FROM: 'Ecom <no-reply@example.com>',
    };

    it('accepts the minimal settings: a host and a sender address', () => {
      expect(() => validateEnv(SMTP)).not.toThrow();
    });

    it('accepts a full config with port, TLS flag and login', () => {
      expect(() =>
        validateEnv({
          ...SMTP,
          SMTP_PORT: '465',
          SMTP_SECURE: 'true',
          SMTP_USER: 'apikey',
          SMTP_PASS: 'secret',
        }),
      ).not.toThrow();
    });

    it('is allowed in production, unlike the log adapter', () => {
      expect(
        () =>
          validateEnv({
            ...SMTP,
            NODE_ENV: 'production',
            RABBITMQ_URL: 'amqp://u:p@broker:5672',
          }),
        // (the fake payment gateway is refused in production for its own reason, tested below)
      ).not.toThrow(/EMAIL_PROVIDER|SMTP|EMAIL_FROM/);
    });

    it('needs a host', () => {
      expect(() => validateEnv({ ...SMTP, SMTP_HOST: undefined })).toThrow(
        /SMTP_HOST/,
      );
      expect(() => validateEnv({ ...SMTP, SMTP_HOST: '  ' })).toThrow(
        /SMTP_HOST/,
      );
    });

    it('needs a sender address', () => {
      expect(() => validateEnv({ ...SMTP, EMAIL_FROM: undefined })).toThrow(
        /EMAIL_FROM/,
      );
      expect(() =>
        validateEnv({ ...SMTP, EMAIL_FROM: 'not-an-address' }),
      ).toThrow(/EMAIL_FROM/);
    });

    it('rejects a port that is not a valid port number', () => {
      expect(() => validateEnv({ ...SMTP, SMTP_PORT: 'abc' })).toThrow(
        /SMTP_PORT/,
      );
      expect(() => validateEnv({ ...SMTP, SMTP_PORT: '70000' })).toThrow(
        /SMTP_PORT/,
      );
    });

    it('rejects an SMTP_SECURE that is not true or false', () => {
      expect(() => validateEnv({ ...SMTP, SMTP_SECURE: 'yes' })).toThrow(
        /SMTP_SECURE/,
      );
    });

    it('wants the login as a pair: a user without a password cannot work', () => {
      expect(() => validateEnv({ ...SMTP, SMTP_USER: 'apikey' })).toThrow(
        /SMTP_USER and SMTP_PASS/,
      );
      expect(() => validateEnv({ ...SMTP, SMTP_PASS: 'secret' })).toThrow(
        /SMTP_USER and SMTP_PASS/,
      );
    });

    it('is not checked when another provider is chosen', () => {
      expect(() =>
        validateEnv({ ...VALID, EMAIL_PROVIDER: 'log' }),
      ).not.toThrow();
    });
  });

  describe('JOB_QUEUE', () => {
    it('defaults to rabbitmq and accepts rabbitmq, or inline only in test (AC-13)', () => {
      expect(() => validateEnv({ ...VALID })).not.toThrow();
      expect(() =>
        validateEnv({ ...VALID, JOB_QUEUE: 'rabbitmq' }),
      ).not.toThrow();
      expect(() =>
        validateEnv({ ...VALID, NODE_ENV: 'test', JOB_QUEUE: 'inline' }),
      ).not.toThrow();
    });

    it('rejects any other value with a clear message (AC-13)', () => {
      expect(() => validateEnv({ ...VALID, JOB_QUEUE: 'kafka' })).toThrow(
        /JOB_QUEUE must be one of: rabbitmq, inline \(got "kafka"\)/,
      );
    });

    it('requires RABBITMQ_URL in production when the queue is rabbitmq, so the local default login is never used (AC-13)', () => {
      const production = {
        ...VALID,
        NODE_ENV: 'production',
        EMAIL_PROVIDER: 'smtp',
        SMTP_HOST: 'smtp.example.com',
        EMAIL_FROM: 'no-reply@example.com',
      };

      expect(() => validateEnv(production)).toThrow(/RABBITMQ_URL/);
      expect(() =>
        validateEnv({ ...production, RABBITMQ_URL: 'amqp://u:p@broker:5672' }),
      ).not.toThrow(/RABBITMQ_URL/);
    });

    it.each(['staging', 'prod', 'Production'])(
      'treats NODE_ENV=%s as not local: the default development login is never used there (AC-13)',
      (NODE_ENV) => {
        expect(() =>
          validateEnv({
            ...VALID,
            NODE_ENV,
            EMAIL_PROVIDER: 'smtp',
            SMTP_HOST: 'smtp.example.com',
            EMAIL_FROM: 'no-reply@example.com',
          }),
        ).toThrow(/RABBITMQ_URL/);
      },
    );

    it.each([undefined, 'development', 'staging', 'production'])(
      'refuses the inline queue when NODE_ENV=%s: only allowed in tests (AC-2)',
      (NODE_ENV) => {
        expect(() =>
          validateEnv({
            ...VALID,
            NODE_ENV,
            JOB_QUEUE: 'inline',
            EMAIL_PROVIDER: 'smtp',
            SMTP_HOST: 'smtp.example.com',
            EMAIL_FROM: 'no-reply@example.com',
          }),
        ).toThrow(/JOB_QUEUE=inline/);
      },
    );

    it('does not accept a blank RABBITMQ_URL where one is required', () => {
      expect(() =>
        validateEnv({
          ...VALID,
          NODE_ENV: 'staging',
          RABBITMQ_URL: '   ',
          EMAIL_PROVIDER: 'smtp',
          SMTP_HOST: 'smtp.example.com',
          EMAIL_FROM: 'no-reply@example.com',
        }),
      ).toThrow(/RABBITMQ_URL/);
    });

    it('does not need RABBITMQ_URL in development or with the inline queue in test', () => {
      expect(() =>
        validateEnv({ ...VALID, NODE_ENV: 'development' }),
      ).not.toThrow();
      expect(() =>
        validateEnv({
          ...VALID,
          NODE_ENV: 'test',
          JOB_QUEUE: 'inline',
          EMAIL_PROVIDER: 'smtp',
          SMTP_HOST: 'smtp.example.com',
          EMAIL_FROM: 'no-reply@example.com',
        }),
      ).not.toThrow();
    });
  });

  describe('GOOGLE_CLIENT_IDS', () => {
    it('is optional: without it sign in with Google is simply off', () => {
      expect(() => validateEnv({ ...VALID })).not.toThrow();
      expect(() =>
        validateEnv({ ...VALID, GOOGLE_CLIENT_IDS: '' }),
      ).not.toThrow();
    });

    it('accepts one or several Google client ids (web, Android, iOS)', () => {
      expect(() =>
        validateEnv({
          ...VALID,
          GOOGLE_CLIENT_IDS: '123-abc.apps.googleusercontent.com',
        }),
      ).not.toThrow();
      expect(() =>
        validateEnv({
          ...VALID,
          GOOGLE_CLIENT_IDS:
            '123-abc.apps.googleusercontent.com, 456-def.apps.googleusercontent.com',
        }),
      ).not.toThrow();
    });

    it.each([
      'not-an-id',
      'abc.example.com',
      '123-abc.apps.googleusercontent.com,oops',
    ])(
      'rejects "%s" with a message that says no client secret is needed',
      (GOOGLE_CLIENT_IDS) => {
        expect(() => validateEnv({ ...VALID, GOOGLE_CLIENT_IDS })).toThrow(
          /GOOGLE_CLIENT_IDS.*client secret is not needed/,
        );
      },
    );
  });

  describe('Unified OAuth / OIDC settings', () => {
    it('accepts valid OAUTH_FRONTEND_URL, GOOGLE_OIDC_* and FACEBOOK_OAUTH_REDIRECT_URI sets', () => {
      expect(() =>
        validateEnv({
          ...VALID,
          OAUTH_FRONTEND_URL: 'https://shop.ecom.vn',
          GOOGLE_OIDC_CLIENT_ID: '123-abc.apps.googleusercontent.com',
          GOOGLE_OIDC_CLIENT_SECRET: 'GOCSPX-secret',
          GOOGLE_OIDC_REDIRECT_URI:
            'https://api.ecom.vn/api/v1/auth/oauth/google/callback',
          FACEBOOK_APP_ID: 'fb-123',
          FACEBOOK_APP_SECRET: 'fb-sec',
          FACEBOOK_OAUTH_REDIRECT_URI:
            'https://api.ecom.vn/api/v1/auth/oauth/facebook/callback',
        }),
      ).not.toThrow();
    });

    it('allows GOOGLE_OIDC_CLIENT_ID fallback from GOOGLE_CLIENT_IDS', () => {
      expect(() =>
        validateEnv({
          ...VALID,
          GOOGLE_CLIENT_IDS: '123-abc.apps.googleusercontent.com',
          GOOGLE_OIDC_CLIENT_SECRET: 'GOCSPX-secret',
          GOOGLE_OIDC_REDIRECT_URI:
            'http://localhost:3000/api/v1/auth/oauth/google/callback',
        }),
      ).not.toThrow();
    });

    it('rejects malformed OAUTH_FRONTEND_URL or GOOGLE_OIDC_CLIENT_ID', () => {
      expect(() =>
        validateEnv({ ...VALID, OAUTH_FRONTEND_URL: 'not-a-url' }),
      ).toThrow(/OAUTH_FRONTEND_URL/);
      expect(() =>
        validateEnv({ ...VALID, GOOGLE_OIDC_CLIENT_ID: 'bad-id' }),
      ).toThrow(/GOOGLE_OIDC_CLIENT_ID/);
    });

    it('fails fast when Google OIDC web config is partial', () => {
      expect(() =>
        validateEnv({ ...VALID, GOOGLE_OIDC_CLIENT_SECRET: 'sec' }),
      ).toThrow(/GOOGLE_OIDC_CLIENT_ID/);
      expect(() =>
        validateEnv({
          ...VALID,
          GOOGLE_OIDC_CLIENT_ID: '123-abc.apps.googleusercontent.com',
          GOOGLE_OIDC_CLIENT_SECRET: 'sec',
        }),
      ).toThrow(/GOOGLE_OIDC_REDIRECT_URI/);
      expect(() =>
        validateEnv({
          ...VALID,
          GOOGLE_OIDC_CLIENT_ID: '123-abc.apps.googleusercontent.com',
          GOOGLE_OIDC_REDIRECT_URI: 'ftp://invalid',
        }),
      ).toThrow(/GOOGLE_OIDC_CLIENT_SECRET/);
    });

    it('fails fast when FACEBOOK_OAUTH_REDIRECT_URI is set without app credentials or valid URL', () => {
      expect(() =>
        validateEnv({
          ...VALID,
          FACEBOOK_OAUTH_REDIRECT_URI:
            'http://localhost:3000/api/v1/auth/oauth/facebook/callback',
        }),
      ).toThrow(/FACEBOOK_APP_ID/);
      expect(() =>
        validateEnv({
          ...VALID,
          FACEBOOK_APP_ID: 'fb-1',
          FACEBOOK_APP_SECRET: 'fb-sec',
          FACEBOOK_OAUTH_REDIRECT_URI: 'not-http',
        }),
      ).toThrow(/FACEBOOK_OAUTH_REDIRECT_URI/);
    });
  });

  describe('JWT settings', () => {
    it('throws when JWT_ACCESS_SECRET is missing', () => {
      expect(() => validateEnv({ DATABASE_URL: VALID.DATABASE_URL })).toThrow(
        /JWT_ACCESS_SECRET/,
      );
    });

    it('throws when JWT_ACCESS_SECRET is shorter than 32 characters', () => {
      expect(() =>
        validateEnv({ ...VALID, JWT_ACCESS_SECRET: 'x'.repeat(31) }),
      ).toThrow(/JWT_ACCESS_SECRET/);
    });

    it.each([
      'JWT_ACCESS_TTL_SECONDS',
      'REFRESH_TOKEN_TTL_SECONDS',
      'SESSION_ABSOLUTE_TTL_SECONDS',
    ])('throws when %s is not a positive integer', (name) => {
      expect(() => validateEnv({ ...VALID, [name]: 'abc' })).toThrow(
        new RegExp(name),
      );
      expect(() => validateEnv({ ...VALID, [name]: '0' })).toThrow(
        new RegExp(name),
      );
      expect(() => validateEnv({ ...VALID, [name]: '-5' })).toThrow(
        new RegExp(name),
      );
    });

    it('accepts the TTL variables when they are positive integers (env values are strings)', () => {
      expect(() =>
        validateEnv({
          ...VALID,
          JWT_ACCESS_TTL_SECONDS: '900',
          REFRESH_TOKEN_TTL_SECONDS: '604800',
          SESSION_ABSOLUTE_TTL_SECONDS: '2592000',
        }),
      ).not.toThrow();
    });
  });

  describe('Inventory settings', () => {
    it('are optional: the defaults apply when none is set', () => {
      expect(() => validateEnv({ ...VALID })).not.toThrow();
    });

    it('accepts whole numbers (env values are strings)', () => {
      expect(() =>
        validateEnv({
          ...VALID,
          RESERVATION_TTL_MINUTES: '15',
          INVENTORY_INFLIGHT_GRACE_SECONDS: '120',
          INVENTORY_MAINTENANCE_INTERVAL_SECONDS: '60',
        }),
      ).not.toThrow();
    });

    it.each([
      ['RESERVATION_TTL_MINUTES', '0'],
      ['RESERVATION_TTL_MINUTES', '-5'],
      ['RESERVATION_TTL_MINUTES', '1.5'],
      ['RESERVATION_TTL_MINUTES', 'fifteen'],
      // 7 days is the longest a delayed job can wait
      ['RESERVATION_TTL_MINUTES', '10081'],
      ['INVENTORY_INFLIGHT_GRACE_SECONDS', '0'],
      ['INVENTORY_MAINTENANCE_INTERVAL_SECONDS', '-1'],
    ])('rejects %s=%s', (name, value) => {
      expect(() => validateEnv({ ...VALID, [name]: value })).toThrow(
        new RegExp(name),
      );
    });

    it('accepts a hold time of exactly 7 days', () => {
      expect(() =>
        validateEnv({ ...VALID, RESERVATION_TTL_MINUTES: '10080' }),
      ).not.toThrow();
    });

    it('lets the maintenance interval be 0, which switches the periodic sweep off', () => {
      expect(() =>
        validateEnv({
          ...VALID,
          INVENTORY_MAINTENANCE_INTERVAL_SECONDS: '0',
        }),
      ).not.toThrow();
    });
  });

  describe('Order settings', () => {
    it('are optional: the defaults apply when none is set', () => {
      expect(() => validateEnv({ ...VALID })).not.toThrow();
    });

    it('accepts whole numbers (env values are strings), and 0 to switch a loop off', () => {
      expect(() =>
        validateEnv({
          ...VALID,
          DATABASE_POOL_MAX: '100',
          DATABASE_POOL_CONNECTION_TIMEOUT_MS: '5000',
          ORDER_OUTBOX_INTERVAL_MS: '1000',
          ORDER_OUTBOX_BATCH_SIZE: '50',
          ORDER_MAINTENANCE_INTERVAL_SECONDS: '60',
        }),
      ).not.toThrow();
      expect(() =>
        validateEnv({
          ...VALID,
          ORDER_OUTBOX_INTERVAL_MS: '0',
          ORDER_MAINTENANCE_INTERVAL_SECONDS: '0',
        }),
      ).not.toThrow();
    });

    it.each([
      ['DATABASE_POOL_MAX', '0'],
      ['DATABASE_POOL_MAX', '1001'],
      ['DATABASE_POOL_MAX', '2.5'],
      ['DATABASE_POOL_CONNECTION_TIMEOUT_MS', '-1'],
      ['DATABASE_POOL_CONNECTION_TIMEOUT_MS', 'soon'],
      ['ORDER_OUTBOX_INTERVAL_MS', '-1'],
      ['ORDER_OUTBOX_INTERVAL_MS', '1.5'],
      ['ORDER_OUTBOX_INTERVAL_MS', 'often'],
      ['ORDER_OUTBOX_BATCH_SIZE', '0'],
      ['ORDER_OUTBOX_BATCH_SIZE', '1001'],
      ['ORDER_OUTBOX_BATCH_SIZE', '2.5'],
      ['ORDER_MAINTENANCE_INTERVAL_SECONDS', '-5'],
    ])('rejects %s=%s', (name, value) => {
      expect(() => validateEnv({ ...VALID, [name]: value })).toThrow(
        new RegExp(name),
      );
    });
  });

  describe('voucher settings', () => {
    it('are optional: the defaults apply when none is set', () => {
      expect(() => validateEnv({ ...VALID })).not.toThrow();
    });

    it('accepts whole numbers, and 0 to switch the sweep off', () => {
      expect(() =>
        validateEnv({
          ...VALID,
          VOUCHER_MAINTENANCE_INTERVAL_SECONDS: '60',
          VOUCHER_TAKE_GRACE_SECONDS: '120',
        }),
      ).not.toThrow();
      expect(() =>
        validateEnv({ ...VALID, VOUCHER_MAINTENANCE_INTERVAL_SECONDS: '0' }),
      ).not.toThrow();
    });

    it.each([
      ['VOUCHER_MAINTENANCE_INTERVAL_SECONDS', '-5'],
      ['VOUCHER_MAINTENANCE_INTERVAL_SECONDS', '1.5'],
      ['VOUCHER_MAINTENANCE_INTERVAL_SECONDS', 'often'],
      ['VOUCHER_TAKE_GRACE_SECONDS', '0'],
      ['VOUCHER_TAKE_GRACE_SECONDS', '2.5'],
      ['VOUCHER_TAKE_GRACE_SECONDS', 'soon'],
    ])('rejects %s=%s', (name, value) => {
      expect(() => validateEnv({ ...VALID, [name]: value })).toThrow(
        new RegExp(name),
      );
    });
  });

  describe('payment settings', () => {
    it('accepts the defaults, and values in range', () => {
      expect(() => validateEnv({ ...VALID })).not.toThrow();
      expect(() =>
        validateEnv({
          ...VALID,
          PAYMENT_GATEWAY: 'fake',
          PAYMENT_WINDOW_MINUTES: '15',
          PAYMENT_MAINTENANCE_INTERVAL_SECONDS: '60',
          PAYMENT_WEBHOOK_TOLERANCE_SECONDS: '300',
        }),
      ).not.toThrow();
      expect(() =>
        validateEnv({ ...VALID, PAYMENT_MAINTENANCE_INTERVAL_SECONDS: '0' }),
      ).not.toThrow();
    });

    it.each([
      ['PAYMENT_WINDOW_MINUTES', '0'],
      ['PAYMENT_WINDOW_MINUTES', '1441'],
      ['PAYMENT_WINDOW_MINUTES', '1.5'],
      ['PAYMENT_MAINTENANCE_INTERVAL_SECONDS', '-1'],
      ['PAYMENT_MAINTENANCE_INTERVAL_SECONDS', 'often'],
      ['PAYMENT_WEBHOOK_TOLERANCE_SECONDS', '0'],
      ['PAYMENT_WEBHOOK_TOLERANCE_SECONDS', '3601'],
    ])('rejects %s=%s', (name, value) => {
      expect(() => validateEnv({ ...VALID, [name]: value })).toThrow(
        new RegExp(name),
      );
    });

    it('refuses a gateway that does not exist', () => {
      expect(() =>
        validateEnv({ ...VALID, PAYMENT_GATEWAY: 'stripe' }),
      ).toThrow(/PAYMENT_GATEWAY/);
    });

    it('needs a key of at least 16 characters to sign the webhooks of the fake gateway', () => {
      expect(() =>
        validateEnv({ ...VALID, PAYMENT_FAKE_WEBHOOK_SECRET: undefined }),
      ).toThrow(/PAYMENT_FAKE_WEBHOOK_SECRET/);
      expect(() =>
        validateEnv({ ...VALID, PAYMENT_FAKE_WEBHOOK_SECRET: 'short' }),
      ).toThrow(/PAYMENT_FAKE_WEBHOOK_SECRET/);
    });

    it('does not allow the fake gateway in production, which moves no real money', () => {
      expect(() =>
        validateEnv({
          ...VALID,
          NODE_ENV: 'production',
          RABBITMQ_URL: 'amqp://u:p@broker:5672',
          EMAIL_PROVIDER: 'smtp',
          SMTP_HOST: 'smtp.example.com',
          EMAIL_FROM: 'Ecom <no-reply@example.com>',
        }),
      ).toThrow(/PAYMENT_GATEWAY=fake/);
    });

    it('accepts payos gateway with valid credentials, even in production', () => {
      expect(() =>
        validateEnv({
          ...VALID,
          NODE_ENV: 'production',
          RABBITMQ_URL: 'amqp://u:p@broker:5672',
          EMAIL_PROVIDER: 'smtp',
          SMTP_HOST: 'smtp.example.com',
          EMAIL_FROM: 'Ecom <no-reply@example.com>',
          PAYMENT_GATEWAY: 'payos',
          PAYOS_CLIENT_ID: 'client-id-123',
          PAYOS_API_KEY: 'api-key-123',
          PAYOS_CHECKSUM_KEY: 'checksum-key-123',
          PAYOS_RETURN_URL: 'https://shop.example.com/checkout/success',
          PAYOS_CANCEL_URL: 'https://shop.example.com/checkout/cancel',
        }),
      ).not.toThrow();
    });

    it('needs the return and cancel pages of PayOS in production, where localhost is no answer', () => {
      const production = {
        ...VALID,
        NODE_ENV: 'production',
        RABBITMQ_URL: 'amqp://u:p@broker:5672',
        EMAIL_PROVIDER: 'smtp',
        SMTP_HOST: 'smtp.example.com',
        EMAIL_FROM: 'Ecom <no-reply@example.com>',
        PAYMENT_GATEWAY: 'payos',
        PAYOS_CLIENT_ID: 'client-id-123',
        PAYOS_API_KEY: 'api-key-123',
        PAYOS_CHECKSUM_KEY: 'checksum-key-123',
      };
      expect(() => validateEnv(production)).toThrow(/PAYOS_RETURN_URL/);
      expect(() =>
        validateEnv({
          ...production,
          PAYOS_RETURN_URL: 'https://shop.example.com/checkout/success',
        }),
      ).toThrow(/PAYOS_CANCEL_URL/);
    });

    it('needs PAYOS_CLIENT_ID, PAYOS_API_KEY, and PAYOS_CHECKSUM_KEY when PAYMENT_GATEWAY=payos', () => {
      const basePayos = {
        ...VALID,
        PAYMENT_GATEWAY: 'payos',
        PAYOS_CLIENT_ID: 'client-123',
        PAYOS_API_KEY: 'key-123',
        PAYOS_CHECKSUM_KEY: 'checksum-123',
      };
      expect(() =>
        validateEnv({ ...basePayos, PAYOS_CLIENT_ID: undefined }),
      ).toThrow(/PAYOS_CLIENT_ID/);
      expect(() => validateEnv({ ...basePayos, PAYOS_API_KEY: '   ' })).toThrow(
        /PAYOS_API_KEY/,
      );
      expect(() =>
        validateEnv({ ...basePayos, PAYOS_CHECKSUM_KEY: '' }),
      ).toThrow(/PAYOS_CHECKSUM_KEY/);
    });
  });

  describe('Cloudinary (profile pictures)', () => {
    const ALL = {
      ...VALID,
      CLOUDINARY_CLOUD_NAME: 'demo-cloud',
      CLOUDINARY_API_KEY: '123456789012345',
      CLOUDINARY_API_SECRET: 'not-a-real-secret',
    };

    it('is optional: no settings at all is fine', () => {
      expect(() => validateEnv({ ...VALID })).not.toThrow();
    });

    it('accepts all three, with or without a folder', () => {
      expect(() => validateEnv(ALL)).not.toThrow();
      expect(() =>
        validateEnv({ ...ALL, CLOUDINARY_FOLDER: 'ecom/avatars' }),
      ).not.toThrow();
    });

    it.each([
      'CLOUDINARY_CLOUD_NAME',
      'CLOUDINARY_API_KEY',
      'CLOUDINARY_API_SECRET',
    ])(
      'refuses a partial setting, naming what is missing (%s absent)',
      (missing) => {
        const partial: Record<string, unknown> = { ...ALL };
        delete partial[missing];
        expect(() => validateEnv(partial)).toThrow(
          new RegExp('missing: ' + missing),
        );
      },
    );

    it('treats a blank value as missing', () => {
      expect(() =>
        validateEnv({ ...ALL, CLOUDINARY_API_SECRET: '   ' }),
      ).toThrow(/CLOUDINARY_API_SECRET/);
    });

    it.each(['a b', 'x/y', 'cloud.name', '../x'])(
      'refuses the cloud name %j (it ends up in an address)',
      (name) => {
        expect(() =>
          validateEnv({ ...ALL, CLOUDINARY_CLOUD_NAME: name }),
        ).toThrow(/CLOUDINARY_CLOUD_NAME/);
      },
    );

    it.each(['/ecom', 'ecom/', 'ecom//avatars', '../avatars', 'a b'])(
      'refuses the folder %j',
      (folder) => {
        expect(() =>
          validateEnv({ ...ALL, CLOUDINARY_FOLDER: folder }),
        ).toThrow(/CLOUDINARY_FOLDER/);
      },
    );

    it('never puts the secret in the error message', () => {
      try {
        validateEnv({ ...ALL, CLOUDINARY_CLOUD_NAME: 'bad name' });
        expect.unreachable();
      } catch (error) {
        expect(String(error)).not.toContain('not-a-real-secret');
      }
    });
  });

  describe('TURNSTILE', () => {
    it('allows omitting TURNSTILE_ENABLED (defaults disabled)', () => {
      expect(() => validateEnv({ ...VALID })).not.toThrow();
    });

    it('requires TURNSTILE_SECRET_KEY when TURNSTILE_ENABLED=true', () => {
      expect(() =>
        validateEnv({ ...VALID, TURNSTILE_ENABLED: 'true' }),
      ).toThrow(/TURNSTILE_SECRET_KEY/);

      expect(() =>
        validateEnv({
          ...VALID,
          TURNSTILE_ENABLED: 'true',
          TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
          TURNSTILE_FAIL_OPEN: 'true',
        }),
      ).not.toThrow();
    });

    it('rejects non-boolean TURNSTILE_ENABLED or TURNSTILE_FAIL_OPEN', () => {
      expect(() => validateEnv({ ...VALID, TURNSTILE_ENABLED: 'yes' })).toThrow(
        /TURNSTILE_ENABLED/,
      );
      expect(() => validateEnv({ ...VALID, TURNSTILE_FAIL_OPEN: '1' })).toThrow(
        /TURNSTILE_FAIL_OPEN/,
      );
    });
  });
});
