import type {
  EmailMessage,
  EmailSender,
} from '../../application/gateways/i-email-sender.gateway.js';
import type { NotificationConfig } from '../notification.config.js';

const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const REQUEST_TIMEOUT_MS = 15000;

/**
 * Sends e-mails through Brevo's transactional HTTP API
 * (POST /v3/smtp/email, `api-key` header). Used where outbound SMTP is
 * blocked or limited, such as Render's free plan.
 */
export class BrevoEmailSender implements EmailSender {
  constructor(
    private readonly config: NotificationConfig,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async send(message: EmailMessage): Promise<void> {
    if (!this.config.emailEnabled) {
      throw new Error('EMAIL_DISABLED');
    }
    if (!EMAIL_PATTERN.test(message.to)) {
      throw new Error('INVALID_ADDRESS');
    }
    if (!this.config.brevoApiKey) {
      throw new Error('BREVO_NOT_CONFIGURED');
    }

    const sender: { email: string; name?: string } = {
      email: this.config.from,
    };
    if (this.config.fromName) sender.name = this.config.fromName.slice(0, 70);

    let response: Response;
    try {
      response = await this.fetchFn(this.config.brevoApiUrl, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'api-key': this.config.brevoApiKey,
        },
        body: JSON.stringify({
          sender,
          to: [{ email: message.to }],
          subject: message.subject,
          htmlContent: message.html,
          textContent: message.text,
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new Error(
        `BREVO_UNREACHABLE: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    if (!response.ok) {
      // Brevo answers errors as { code, message }; never echo the API key.
      let detail = '';
      try {
        const body = (await response.json()) as {
          code?: string;
          message?: string;
        };
        detail = [body.code, body.message].filter(Boolean).join(': ');
      } catch {
        // body was not JSON
      }
      throw new Error(
        `BREVO_REJECTED ${response.status}${detail ? ` ${detail}` : ''}`,
      );
    }
  }
}
