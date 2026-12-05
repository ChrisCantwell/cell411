"use strict";
// Branded e-mail bodies for account confirmation and password reset.
// Pure string builders shared by the server mail adapter and unit tests.

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function emailOf(user) {
  if (!user) return "";
  if (typeof user.get === "function") return String(user.get("email") || "");
  return String(user.email || "");
}

function shell({ title, intro, actionLabel, link, outro, footer }) {
  const safeLink = escapeHtml(link);
  return [
    '<!doctype html><html><body style="margin:0;padding:0;background:#eef2f6;',
    'font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"',
    ' style="background:#eef2f6;padding:24px 8px;"><tr><td align="center">',
    '<table role="presentation" width="520" cellpadding="0" cellspacing="0"',
    ' style="max-width:520px;width:100%;background:#ffffff;border-radius:10px;',
    'overflow:hidden;box-shadow:0 2px 8px rgba(20,50,80,0.12);">',
    '<tr><td style="background:#14507d;padding:18px 24px;">',
    '<span style="font-size:22px;font-weight:700;color:#ffffff;letter-spacing:1px;">',
    "CELL411</span></td></tr>",
    '<tr><td style="padding:28px 24px 8px 24px;">',
    '<p style="margin:0 0 14px 0;font-size:16px;color:#22303c;">',
    escapeHtml(intro), "</p>",
    '<table role="presentation" cellpadding="0" cellspacing="0"><tr><td',
    ' style="background:#1976d2;border-radius:6px;">',
    '<a href="', safeLink, '" style="display:inline-block;padding:13px 26px;',
    'font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;">',
    escapeHtml(actionLabel), "</a></td></tr></table>",
    '<p style="margin:22px 0 6px 0;font-size:13px;color:#5a6b7a;">',
    escapeHtml(outro), "</p>",
    '<p style="margin:0 0 6px 0;font-size:12px;color:#5a6b7a;word-break:break-all;">',
    safeLink, "</p>",
    "</td></tr>",
    '<tr><td style="padding:8px 24px 24px 24px;">',
    '<p style="margin:0;font-size:12px;color:#8496a6;">', escapeHtml(footer), "</p>",
    "</td></tr></table></td></tr></table></body></html>",
  ].join("");
}

function verificationEmail({ link, appName = "Cell411", user } = {}) {
  const email = emailOf(user);
  return {
    subject: `Confirm your ${appName} email address`,
    text: [
      `Welcome to ${appName}!`,
      "",
      "Confirm this email address to activate your account:",
      link,
      "",
      `This link works once and expires in 7 days. If you did not create a ${appName} account, you can ignore this email.`,
    ].join("\n"),
    html: shell({
      title: "Confirm your email",
      intro: `Welcome to ${appName}! Confirm this email address to activate your account, then log in.`,
      actionLabel: "Confirm my email",
      link,
      outro: "This link works once and expires in 7 days. If the button doesn't work, copy and paste the link below into your browser.",
      footer: `Sent to ${email} because a ${appName} account was created with this address. If that wasn't you, no action is needed.`,
    }),
  };
}

function passwordResetEmail({ link, appName = "Cell411", user } = {}) {
  const email = emailOf(user);
  return {
    subject: `Reset your ${appName} password`,
    text: [
      `Someone asked to reset the ${appName} password for this address:`,
      link,
      "",
      "If that wasn't you, you can ignore this email — the password stays unchanged.",
    ].join("\n"),
    html: shell({
      title: "Reset your password",
      intro: `Someone asked to reset the ${appName} password for this address. Choose a new password with the button below.`,
      actionLabel: "Choose a new password",
      link,
      outro: "If you didn't ask for this, you can safely ignore this email — your password stays unchanged.",
      footer: `Sent to ${email}.`,
    }),
  };
}

function historicalClaimEmail({token, expiresMinutes=15}={}) {
  if(typeof token!=="string" || !/^[A-Za-z0-9_-]{43}$/.test(token))throw Error("invalid proof");
  const intro="Confirm your new Cell411 account email first, then enter this single-use historical recovery proof in the recovery form.";
  return {subject:"Confirm Cell411 historical recovery",text:intro+"\n\n"+token+"\n\nExpires in "+expiresMinutes+" minutes. If you did not request recovery, ignore this message.",
    html:"<p>"+escapeHtml(intro)+"</p><code>"+escapeHtml(token)+"</code><p>Expires in "+Number(expiresMinutes)+" minutes.</p>"};
}
module.exports = { verificationEmail, passwordResetEmail, historicalClaimEmail, escapeHtml };
