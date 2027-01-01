import nodemailer from "nodemailer";

/** Which Gmail account to send from. */
export type MailAccount = "default" | "customer";

/**
 * Sends mail through Gmail SMTP.
 *
 * - "default" uses GMAIL_USER / GMAIL_APP_PASSWORD (the account also used for
 *   Supabase auth email). Used for internal mail like payslips.
 * - "customer" uses CUSTOMER_GMAIL_USER / CUSTOMER_GMAIL_APP_PASSWORD so
 *   customer-facing mail (e.g. COT file delivery) comes from the business
 *   address. Falls back to the default account if those aren't set.
 *
 * Gmail SMTP only lets you send AS the authenticated account (or a verified
 * "Send mail as" alias), so a different sender needs its own App Password.
 * Returns a friendly result rather than throwing.
 */
export async function sendMail(opts: {
  to: string;
  subject: string;
  html: string;
  account?: MailAccount;
}): Promise<{ ok: boolean; message?: string }> {
  const useCustomer = opts.account === "customer";
  const user = useCustomer
    ? process.env.CUSTOMER_GMAIL_USER || process.env.GMAIL_USER
    : process.env.GMAIL_USER;
  const pass = useCustomer
    ? process.env.CUSTOMER_GMAIL_APP_PASSWORD || process.env.GMAIL_APP_PASSWORD
    : process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) {
    const vars = useCustomer
      ? "CUSTOMER_GMAIL_USER / CUSTOMER_GMAIL_APP_PASSWORD (or GMAIL_USER / GMAIL_APP_PASSWORD)"
      : "GMAIL_USER / GMAIL_APP_PASSWORD";
    return { ok: false, message: `Email is not configured yet (${vars}).` };
  }

  const fromName = useCustomer ? "Teacher Eva & Manuel Educational Services" : "TEM Tracker";

  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user, pass },
  });

  try {
    await transport.sendMail({
      from: `${fromName} <${user}>`,
      to: opts.to,
      subject: opts.subject,
      html: opts.html,
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Failed to send email." };
  }
}
