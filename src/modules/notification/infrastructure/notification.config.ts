export const NOTIFICATION_CONFIG = Symbol('NOTIFICATION_CONFIG');
export const NOTIFICATION_APP_URL = Symbol('NOTIFICATION_APP_URL');

export interface NotificationConfig {
  enabled: boolean;
  defaultLocale: string;
  emailEnabled: boolean;
  from: string;
  /** Display name of the sender, optional. */
  fromName?: string;
  /** Which adapter sends e-mails: SMTP relay or Brevo HTTP API. */
  emailProvider: 'smtp' | 'brevo';
  /** Brevo API key (EMAIL_PROVIDER=brevo). */
  brevoApiKey?: string;
  brevoApiUrl: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser?: string;
  smtpPassword?: string;
  /** Web app origin, used to build links sent by e-mail. */
  appUrl: string;
}

export function notificationConfig(
  env: NodeJS.ProcessEnv = process.env,
): NotificationConfig {
  const bool = (key: string, fallback: string) => {
    const value = env[key] ?? fallback;
    if (!['true', 'false'].includes(value)) {
      throw new Error(`${key} must be true or false`);
    }
    return value === 'true';
  };
  const integer = (key: string, fallback: number, min: number, max: number) => {
    const raw = env[key] ?? String(fallback);
    const value = Number(raw);
    if (!/^\d+$/.test(raw) || value < min || value > max) {
      throw new Error(`Invalid ${key}`);
    }
    return value;
  };

  const language = env.NOTIFICATIONS_DEFAULT_LOCALE ?? 'fr';
  if (!['fr', 'en'].includes(language)) {
    throw new Error('Invalid NOTIFICATIONS_DEFAULT_LOCALE');
  }

  const emailEnabled = bool('EMAIL_ENABLED', 'false');
  const from = env.EMAIL_FROM_ADDRESS ?? '';
  const smtpHost = env.SMTP_HOST ?? '';
  const emailProvider = env.EMAIL_PROVIDER ?? 'smtp';
  if (emailProvider !== 'smtp' && emailProvider !== 'brevo') {
    throw new Error('EMAIL_PROVIDER must be smtp or brevo');
  }
  const brevoApiKey = env.BREVO_API_KEY || undefined;
  if (emailEnabled && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(from)) {
    throw new Error('A valid EMAIL_FROM_ADDRESS is required');
  }
  if (emailEnabled && emailProvider === 'smtp' && !smtpHost) {
    throw new Error('SMTP_HOST is required when EMAIL_PROVIDER=smtp');
  }
  if (emailEnabled && emailProvider === 'brevo' && !brevoApiKey) {
    throw new Error('BREVO_API_KEY is required when EMAIL_PROVIDER=brevo');
  }
  const brevoApiUrl = new URL(
    env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email',
  ).toString();
  if (!!env.SMTP_USER !== !!env.SMTP_PASSWORD) {
    throw new Error('SMTP_USER and SMTP_PASSWORD must be configured together');
  }

  return {
    enabled: bool('NOTIFICATIONS_ENABLED', 'true'),
    defaultLocale: language,
    emailEnabled,
    from,
    fromName: env.EMAIL_FROM_NAME || undefined,
    emailProvider,
    brevoApiKey,
    brevoApiUrl,
    smtpHost,
    smtpPort: integer('SMTP_PORT', 587, 1, 65535),
    smtpSecure: bool('SMTP_SECURE', 'false'),
    smtpUser: env.SMTP_USER,
    smtpPassword: env.SMTP_PASSWORD,
    appUrl: new URL(env.AUTH_WEB_ORIGIN || 'http://localhost:4200').origin,
  };
}
