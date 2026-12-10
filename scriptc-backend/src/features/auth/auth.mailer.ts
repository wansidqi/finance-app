import { config } from "../../shared/config";

// Sends the one-time sign-in code. Providers with a free tier, called over HTTPS with fetch:
//   MAIL_PROVIDER=resend  (RESEND_API_KEY; sending to any address needs a verified domain)
//   MAIL_PROVIDER=brevo   (BREVO_API_KEY; a single verified sender address is enough)
//   MAIL_PROVIDER=console (development only: prints the code in the server log)
// MAIL_FROM is the sender address, e.g. "Zakat Tracker <login@example.com>" (resend) or
// "login@example.com" (brevo).

export function mailConfigured(): boolean {
  const p = config.mailProvider;
  if (p === "console") return true;
  if (p === "resend") return config.resendApiKey !== "" && config.mailFrom !== "";
  if (p === "brevo") return config.brevoApiKey !== "" && config.mailFrom !== "";
  return false;
}

function text(code: string): string {
  return `Your sign-in code is ${code}\n\nIt expires in 10 minutes. If you did not ask for it, ignore this email: nobody can sign in without the code.`;
}

const SUBJECT = "Your sign-in code";

/** Throws when the provider refuses, so the caller can report that the email was not sent. */
export async function sendLoginCode(to: string, code: string): Promise<void> {
  const p = config.mailProvider;
  if (p === "console") {
    console.log(`[auth] sign-in code for ${to}: ${code}`);
    return;
  }
  let resp: Response;
  if (p === "resend") {
    resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${config.resendApiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ from: config.mailFrom, to: [to], subject: SUBJECT, text: text(code) }),
    });
  } else if (p === "brevo") {
    resp = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": config.brevoApiKey, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sender: { email: config.mailFrom }, to: [{ email: to }], subject: SUBJECT, textContent: text(code) }),
    });
  } else {
    throw new Error("email sign-in is not set up (MAIL_PROVIDER)");
  }
  if (!resp.ok) {
    const detail = await resp.text().catch(() => "");
    throw new Error(`mail provider answered ${resp.status}: ${detail.slice(0, 200)}`);
  }
}
