/**
 * Mobile server stand-in for web backend/services/EmailService.ts.
 *
 * Web sends the finance intimation mails (payment requested/aligned/completed/cancelled, UTR
 * recorded, milestone due, payment sheet submitted) through nodemailer, which is NOT installed on
 * the mobile server and may not be added. So an action taken from the app is recorded exactly as on
 * web, but its intimation EMAIL is not sent (WhatsApp parts still run). Logged, never thrown, which
 * keeps web's best-effort, fire-and-forget contract in lib/accounts/notify.ts.
 */
export class EmailService {
    static async sendEmail(opts: { to: string | string[]; subject: string; html: string; [k: string]: unknown }): Promise<boolean> {
        const count = Array.isArray(opts.to) ? opts.to.length : 1;
        console.warn(`[EmailService] email not sent from the mobile server (no mail transport): "${opts.subject}" to ${count} recipient(s)`);
        return false;
    }
}
