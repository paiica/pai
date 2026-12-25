"use client";

import { useState, useEffect, useId } from "react";
import dynamic from "next/dynamic";
import useSWR from "swr";
import toast from "react-hot-toast";
import Link from "next/link";
import {
  Mail, Save, Loader2, ArrowUpRight, ToggleLeft, ToggleRight,
  Code2, Eye, ChevronDown, ChevronUp, ChevronRight, RefreshCw, Tag, Send,
  Search, X, PencilLine, LayoutGrid, AlertTriangle,
} from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const MonacoEditor = dynamic(
  () => import("@monaco-editor/react"),
  { ssr: false, loading: () => <div className="h-96 bg-slate-900 rounded-xl animate-pulse" /> },
) as any;

const RichTextEditor = dynamic(
  () => import("@/components/RichTextEditor"),
  { ssr: false, loading: () => <div className="h-40 bg-slate-50 animate-pulse rounded-xl" /> },
);

// Every template is built from emailShell(body) — the body sits between
// these two markers. Visual mode edits only that inner fragment so the
// branded header/footer (a fixed table layout) never goes anywhere near
// TipTap's schema, which can't represent it.
const BODY_TD_RE = /(<!-- BODY[\s\S]*?<td[^>]*style="padding:40px"[^>]*>\s*)([\s\S]*?)(\s*<\/td>\s*<\/tr>\s*\n\s*<!-- FOOTER)/;

function extractBody(html: string): string | null {
  const m = html.match(BODY_TD_RE);
  return m ? m[2] : null;
}

function injectBody(html: string, newBody: string): string {
  if (!BODY_TD_RE.test(html)) return html;
  return html.replace(BODY_TD_RE, (_m, pre, _old, post) => `${pre}${newBody}${post}`);
}

// TipTap only knows headings/paragraphs/lists/bold-italic/links — a styled
// CTA button or a data table (both common in these templates) would
// silently flatten to plain text the moment it's opened here.
const EMAIL_BODY_HAS_RICH_MARKUP = /<table|<div style|<td style/i;

// ─── Shell builder ────────────────────────────────────────────────────────────
// Generates the complete email HTML. Admins edit this entire document.

// Emails are viewed by external recipients, so this must never fall back to
// localhost — even in an environment where NEXT_PUBLIC_LMS_URL isn't set.
const LMS_URL = process.env.NEXT_PUBLIC_LMS_URL || "https://paii.ca";

function emailShell(body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
</head>
<body style="margin:0;padding:0;background:#f7f8fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 20px">
    <tr><td align="center">
      <table width="520" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:16px;border:1px solid #e2e8f0;overflow:hidden">

        <!-- HEADER — edit brand colours, logo, tagline here -->
        <tr><td style="background:linear-gradient(135deg,#0f172a 0%,#1e3a5f 100%);padding:28px 40px;text-align:center">
          <img src="${LMS_URL}/paii.logo.png" alt="Professional Artificial Intelligence Institute" width="160" style="height:auto;display:block;margin:0 auto 10px;filter:brightness(0) invert(1)" />
          <p style="margin:0;color:rgba(255,255,255,0.45);font-size:12px;letter-spacing:0.5px">paii.ca</p>
        </td></tr>

        <!-- BODY — main email content -->
        <tr><td style="padding:40px">
${body}
        </td></tr>

        <!-- FOOTER — edit copyright, links here -->
        <tr><td style="padding:20px 40px;border-top:1px solid #f1f5f9;text-align:center">
          <p style="margin:0;font-size:12px;color:#cbd5e1">© ${new Date().getFullYear()} Professional Artificial Intelligence Institute. All rights reserved.</p>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

// ─── Preview sample data ──────────────────────────────────────────────────────
// Every placeholder name that appears in any template's `variables` list,
// mapped to a realistic sample value — used only to render the Preview tab
// so an admin sees what a real email looks like instead of raw {{tokens}}.
// Code/Visual modes still show (and save) the literal placeholder text.
const PREVIEW_SAMPLE_VALUES: Record<string, string> = {
  firstName: "John", name: "John", senderName: "Jane Smith", leadName: "Alex Rivera",
  itemName: "AI Practitioner Certification (CAIP)", certTitle: "AI Practitioner Certification",
  certAcronym: "CAIP", certNumber: "PAII-CERT-2026-A1B2C3", programTitle: "AI Leadership Program",
  planName: "Professional Membership", membershipNumber: "PAII-MEM-2026-X7Y8Z9",
  oldPlanName: "Starter Membership", newPlanName: "Professional Membership",
  amount: "$299.00", amountPaid: "$299.00", renewalFee: "$99.00", currency: "USD",
  receiptLink: "https://paii.ca/orders/sample/receipt", link: "https://paii.ca",
  verificationUrl: "https://paii.ca/verify/PAII-CERT-2026-A1B2C3", renewLink: "https://paii.ca/certificates/renew",
  inviteLink: "https://paii.ca/invite/sample", dashboardLink: "https://paii.ca/dashboard",
  registerUrl: "https://paii.ca/events/sample/register", contactUrl: "https://paii.ca/support",
  meetingLink: "https://paii.ca/meet/sample",
  expiresAt: "December 31, 2027", newExpiresAt: "December 31, 2028", expiredAt: "December 31, 2026",
  scheduledAt: "January 15, 2027, 10:00 AM EST", oldDate: "January 15, 2027", newDate: "January 22, 2027",
  examDate: "January 15, 2027", eventDate: "January 15, 2027",
  daysRemaining: "30", pduEarned: "32", pduRequired: "40",
  score: "82%", attemptsLeft: "2",
  reason: "Administrative review", roleLabel: "Professor", role: "Instructor",
  courseTitle: "Introduction to Machine Learning", sessionTitle: "Live Proctored Exam Session",
  orgName: "Acme Corporation", institutionName: "Example University",
  eventTitle: "AI in Practice: Live Workshop", eventSummary: "A hands-on session covering real-world AI deployment.",
  location: "Toronto, ON", referralCode: "JOHN2026",
};

function fillPreviewSamples(html: string, variables?: string[]): string {
  if (!variables?.length) return html;
  let out = html;
  for (const token of variables) {
    const key = token.replace(/\{\{|\}\}/g, "");
    const sample = PREVIEW_SAMPLE_VALUES[key];
    if (sample) out = out.split(token).join(sample);
  }
  return out;
}

// ─── Template definitions ─────────────────────────────────────────────────────

interface TemplateDef {
  key: string;
  name: string;
  description: string;
  category: string;
  categoryColor: string;
  defaultSubject: string;
  variables?: string[];
  note?: string;
  defaultHtml: string; // full email HTML — body + shell
}

const TEMPLATES: TemplateDef[] = [
  {
    key: "verification",
    name: "Email Verification",
    description: "Sent when a user registers or requests a re-verification link.",
    category: "Account",
    categoryColor: "blue",
    defaultSubject: "Verify your PAII email address",
    variables: ["{{firstName}}", "{{link}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi {{firstName}},</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Thanks for creating your PAII account. Please verify your email address to activate your learning portal.</p>
          <div style="text-align:center;margin:32px 0">
            <a href="{{link}}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px;letter-spacing:0.2px">Verify Email Address</a>
          </div>
          <p style="margin:0 0 8px;font-size:13px;color:#94a3b8;line-height:1.6">Or copy this link into your browser:</p>
          <p style="margin:0 0 24px;font-size:12px;color:#94a3b8;word-break:break-all">{{link}}</p>
          <p style="margin:0;font-size:13px;color:#94a3b8">This link expires in 24 hours. If you didn't create this account, you can safely ignore this email.</p>`),
  },
  {
    key: "reset",
    name: "Password Reset",
    description: "Sent when a user requests to reset their password.",
    category: "Account",
    categoryColor: "blue",
    defaultSubject: "Reset your PAII password",
    variables: ["{{firstName}}", "{{link}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi {{firstName}},</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">We received a request to reset your PAII account password. Click the button below to choose a new password.</p>
          <div style="text-align:center;margin:32px 0">
            <a href="{{link}}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px;letter-spacing:0.2px">Reset Password</a>
          </div>
          <p style="margin:0 0 8px;font-size:13px;color:#94a3b8;line-height:1.6">Or copy this link into your browser:</p>
          <p style="margin:0 0 24px;font-size:12px;color:#94a3b8;word-break:break-all">{{link}}</p>
          <p style="margin:0;font-size:13px;color:#94a3b8">This link expires in 1 hour. If you didn't request a password reset, you can safely ignore this email — your password will not be changed.</p>`),
  },
  {
    key: "purchase",
    name: "Purchase Confirmation",
    description: "Sent after a successful Stripe payment.",
    category: "Payments",
    categoryColor: "green",
    defaultSubject: "Payment confirmed — {item}",
    variables: ["{{firstName}}", "{{itemName}}", "{{amount}}", "{{receiptLink}}"],
    note: "{item} → product name.",
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi {{firstName}},</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Your payment was successful. Here's a summary of your order.</p>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:20px 24px;margin:0 0 24px">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr><td style="font-size:13px;color:#64748b;padding:6px 0;border-bottom:1px solid #e2e8f0">Item</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:6px 0;border-bottom:1px solid #e2e8f0">{{itemName}}</td></tr>
              <tr><td style="font-size:13px;color:#64748b;padding:6px 0">Amount Paid</td><td style="font-size:18px;color:#0f172a;font-weight:900;text-align:right;padding:6px 0">{{amount}}</td></tr>
            </table>
          </div>
          <p style="margin:24px 0;text-align:center">
            <a href="{{receiptLink}}" style="display:inline-block;background:#f8fafc;color:#0f172a;text-decoration:none;font-size:14px;font-weight:600;padding:12px 28px;border-radius:10px;border:1px solid #e2e8f0">View Receipt →</a>
          </p>
          <p style="margin:0;font-size:13px;color:#94a3b8;line-height:1.6">You can view your enrollment and start learning from your learning portal.</p>`),
  },
  {
    key: "free_enrollment",
    name: "Free Enrollment",
    description: "Sent when a student is enrolled in a free course or certification.",
    category: "Enrollment",
    categoryColor: "emerald",
    defaultSubject: "You're enrolled — {item}",
    variables: ["{{firstName}}", "{{itemName}}"],
    note: "{item} → course/cert name.",
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi {{firstName}},</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">You've been successfully enrolled in the following program:</p>
          <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:20px 24px;margin:0 0 24px;text-align:center">
            <p style="margin:0;font-size:18px;font-weight:900;color:#15803d">{{itemName}}</p>
            <p style="margin:6px 0 0;font-size:13px;color:#16a34a">Free Enrollment</p>
          </div>
          <div style="text-align:center;margin:28px 0">
            <a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Start Learning →</a>
          </div>`),
  },
  {
    key: "certificate",
    name: "Certificate Issued",
    description: "Sent when an admin issues a certificate to a student.",
    category: "Certificates",
    categoryColor: "amber",
    defaultSubject: "Congratulations — You've earned your {acronym} certificate!",
    variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{certNumber}}", "{{expiresAt}}", "{{verificationUrl}}"],
    note: "{acronym} → cert acronym.",
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Congratulations, {{firstName}}!</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">You've successfully earned your PAII certificate. This is a significant professional achievement.</p>
          <div style="background:linear-gradient(135deg,#fef3c7,#fde68a);border:1px solid #fcd34d;border-radius:12px;padding:24px;margin:0 0 24px;text-align:center">
            <p style="margin:0 0 4px;font-size:28px;font-weight:900;color:#92400e;letter-spacing:2px">{{certAcronym}}</p>
            <p style="margin:0 0 12px;font-size:15px;font-weight:700;color:#78350f">{{certTitle}}</p>
            <p style="margin:0;font-size:12px;color:#92400e;letter-spacing:1px">CERTIFICATE NO. {{certNumber}}</p>
          </div>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px 20px;margin:0 0 24px">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr><td style="font-size:13px;color:#64748b;padding:4px 0">Valid Until</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:4px 0">{{expiresAt}}</td></tr>
              <tr><td style="font-size:13px;color:#64748b;padding:4px 0">Verify At</td><td style="font-size:13px;text-align:right;padding:4px 0"><a href="{{verificationUrl}}" style="color:#3b82f6">paii.ca/verify</a></td></tr>
            </table>
          </div>
          <div style="text-align:center;margin:28px 0">
            <a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">View My Certificate →</a>
          </div>`),
  },
  {
    key: "exam_booked",
    name: "Exam Booked",
    description: "Sent when a student books an exam session.",
    category: "Exams",
    categoryColor: "purple",
    defaultSubject: "Exam booked — {certTitle}",
    variables: ["{{firstName}}", "{{certTitle}}", "{{sessionTitle}}", "{{examDate}}", "{{meetingLink}}"],
    note: "{certTitle} → cert title.",
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Exam Confirmed, {{firstName}}!</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Your exam session for <strong>{{certTitle}}</strong> has been booked successfully.</p>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:20px 24px;margin:0 0 24px">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr><td style="font-size:13px;color:#64748b;padding:5px 0">Session</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:5px 0">{{sessionTitle}}</td></tr>
              <tr><td style="font-size:13px;color:#64748b;padding:5px 0">Date &amp; Time</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:5px 0">{{examDate}}</td></tr>
              <tr><td style="font-size:13px;color:#64748b;padding:5px 0">Meeting Link</td><td style="font-size:13px;text-align:right;padding:5px 0"><a href="{{meetingLink}}" style="color:#3b82f6">Join Session</a></td></tr>
            </table>
          </div>
          <p style="margin:0 0 16px;font-size:13px;color:#64748b;line-height:1.6">The exam link will become available in your portal 3 minutes before the session starts.</p>
          <div style="text-align:center;margin:24px 0">
            <a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Go to My Portal →</a>
          </div>
          <p style="margin:0;font-size:13px;color:#94a3b8">Good luck on your exam!</p>`),
  },
  {
    key: "exam_reminder",
    name: "Exam Reminder (24h Before)",
    description: "Sent automatically 24 hours before the exam — runs daily at 8 AM UTC.",
    category: "Exams",
    categoryColor: "purple",
    defaultSubject: "Reminder: Your {certTitle} exam is tomorrow",
    variables: ["{{firstName}}", "{{certTitle}}", "{{sessionTitle}}", "{{examDate}}", "{{meetingLink}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Exam Tomorrow — {{firstName}}!</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">This is a friendly reminder that your <strong>{{certTitle}}</strong> exam is scheduled for <strong>tomorrow</strong>.</p>
          <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:12px;padding:20px 24px;margin:0 0 24px">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr><td style="font-size:13px;color:#1e40af;padding:5px 0">Session</td><td style="font-size:13px;color:#1e3a8a;font-weight:600;text-align:right;padding:5px 0">{{sessionTitle}}</td></tr>
              <tr><td style="font-size:13px;color:#1e40af;padding:5px 0">Date &amp; Time</td><td style="font-size:13px;color:#1e3a8a;font-weight:600;text-align:right;padding:5px 0">{{examDate}}</td></tr>
              <tr><td style="font-size:13px;color:#1e40af;padding:5px 0">Meeting Link</td><td style="font-size:13px;text-align:right;padding:5px 0"><a href="{{meetingLink}}" style="color:#3b82f6">Join Session</a></td></tr>
            </table>
          </div>
          <p style="margin:0 0 16px;font-size:13px;color:#64748b;line-height:1.6">Make sure you're in a quiet space with a stable internet connection. Get a good night's sleep and review your study materials tonight.</p>
          <div style="text-align:center;margin:24px 0">
            <a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Go to My Portal →</a>
          </div>`),
  },
  {
    key: "exam_passed",
    name: "Exam Passed",
    description: "Sent when a student submits an exam and passes.",
    category: "Exams",
    categoryColor: "purple",
    defaultSubject: "You passed your {certTitle} exam!",
    variables: ["{{firstName}}", "{{certTitle}}", "{{score}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">You Passed, {{firstName}}!</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Excellent work — you've passed your <strong>{{certTitle}}</strong> exam.</p>
          <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:24px;margin:0 0 24px;text-align:center">
            <p style="margin:0 0 4px;font-size:48px;font-weight:900;color:#15803d">{{score}}</p>
            <p style="margin:0;font-size:14px;color:#16a34a;font-weight:600;text-transform:uppercase;letter-spacing:1px">Passing Score</p>
          </div>
          <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6">Your certificate will be reviewed and issued by the PAII team. You'll receive a separate email once it's ready. Congratulations on this achievement!</p>`),
  },
  {
    key: "exam_failed",
    name: "Exam Failed",
    description: "Sent when a student submits an exam and does not pass.",
    category: "Exams",
    categoryColor: "purple",
    defaultSubject: "Exam result — {certTitle}",
    variables: ["{{firstName}}", "{{certTitle}}", "{{score}}", "{{attemptsLeft}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Exam Result — {{firstName}}</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Unfortunately, you did not pass your <strong>{{certTitle}}</strong> exam this time.</p>
          <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:12px;padding:24px;margin:0 0 24px;text-align:center">
            <p style="margin:0 0 4px;font-size:48px;font-weight:900;color:#c2410c">{{score}}</p>
            <p style="margin:0;font-size:14px;color:#ea580c;font-weight:600;text-transform:uppercase;letter-spacing:1px">Score — Did Not Pass</p>
          </div>
          <p style="margin:0 0 16px;font-size:13px;color:#64748b;line-height:1.6">You have <strong>{{attemptsLeft}}</strong> retake attempt(s) remaining. You can book a new exam session from your portal.</p>
          <div style="text-align:center;margin:24px 0">
            <a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Go to My Portal →</a>
          </div>`),
  },
  {
    key: "payment_failed",
    name: "Payment Failed",
    description: "Sent when a Stripe checkout session expires without payment.",
    category: "Payments",
    categoryColor: "red",
    defaultSubject: "Payment failed — {item}",
    variables: ["{{firstName}}", "{{itemName}}"],
    note: "{item} → product name.",
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Payment Failed — {{firstName}}</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">We were unable to process your payment for <strong>{{itemName}}</strong>.</p>
          <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:16px 20px;margin:0 0 24px">
            <p style="margin:0;font-size:13px;color:#dc2626;line-height:1.6">Common reasons: insufficient funds, an expired card, or the transaction was declined by your card issuer. Please verify your payment details and try again.</p>
          </div>
          <div style="text-align:center;margin:28px 0">
            <a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Try Again →</a>
          </div>
          <p style="margin:0;font-size:13px;color:#94a3b8">If this issue persists, please contact your bank or reach out to us at <a href="mailto:support@paii.ca" style="color:#3b82f6">support@paii.ca</a>.</p>`),
  },
  {
    key: "certificate_revoked",
    name: "Certificate Revoked",
    description: "Sent when an admin revokes a student's certificate.",
    category: "Certificates",
    categoryColor: "amber",
    defaultSubject: "Important: Your {acronym} certificate has been revoked",
    variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{certNumber}}"],
    note: "{acronym} → cert acronym.",
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Certificate Update — {{firstName}}</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Your PAII certificate has been revoked. Please review the details below.</p>
          <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:20px 24px;margin:0 0 24px">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr><td style="font-size:13px;color:#64748b;padding:4px 0">Certification</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:4px 0">{{certAcronym}} — {{certTitle}}</td></tr>
              <tr><td style="font-size:13px;color:#64748b;padding:4px 0">Certificate No.</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:4px 0">{{certNumber}}</td></tr>
              <tr><td style="font-size:13px;color:#64748b;padding:4px 0">Status</td><td style="font-size:13px;color:#dc2626;font-weight:700;text-align:right;padding:4px 0">Revoked</td></tr>
            </table>
          </div>
          <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6">If you believe this is an error or would like to appeal this decision, please contact us at <a href="mailto:support@paii.ca" style="color:#3b82f6">support@paii.ca</a>.</p>`),
  },
  {
    key: "certificate_renewed",
    name: "Certificate Renewed",
    description: "Sent when a student successfully renews an expiring/expired certificate.",
    category: "Certificates",
    categoryColor: "amber",
    defaultSubject: "Your {acronym} certificate has been renewed!",
    variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{certNumber}}", "{{newExpiresAt}}", "{{verificationUrl}}"],
    note: "{acronym} → cert acronym.",
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Renewed, {{firstName}}!</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Your PAII certificate has been successfully renewed. Thanks for keeping your credential current.</p>
          <div style="background:linear-gradient(135deg,#f0fdf4,#bbf7d0);border:1px solid #86efac;border-radius:12px;padding:24px;margin:0 0 24px;text-align:center">
            <p style="margin:0 0 4px;font-size:28px;font-weight:900;color:#15803d;letter-spacing:2px">{{certAcronym}}</p>
            <p style="margin:0 0 12px;font-size:15px;font-weight:700;color:#166534">{{certTitle}}</p>
            <p style="margin:0;font-size:12px;color:#15803d;letter-spacing:1px">CERTIFICATE NO. {{certNumber}}</p>
          </div>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px 20px;margin:0 0 24px">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr><td style="font-size:13px;color:#64748b;padding:4px 0">New Valid Until</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:4px 0">{{newExpiresAt}}</td></tr>
              <tr><td style="font-size:13px;color:#64748b;padding:4px 0">Verify At</td><td style="font-size:13px;text-align:right;padding:4px 0"><a href="{{verificationUrl}}" style="color:#3b82f6">paii.ca/verify</a></td></tr>
            </table>
          </div>
          <div style="text-align:center;margin:28px 0">
            <a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">View My Certificate →</a>
          </div>`),
  },
  {
    key: "certificate_expiring",
    name: "Certificate Expiring Soon",
    description: "Sent automatically as a certificate approaches (or passes) its expiry date — runs daily at 9 AM UTC.",
    category: "Certificates",
    categoryColor: "amber",
    defaultSubject: "Your {acronym} certificate expires in {days} days",
    variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{expiresAt}}", "{{daysRemaining}}", "{{pduEarned}}", "{{pduRequired}}", "{{renewalFee}}", "{{renewLink}}"],
    note: "{acronym} → cert acronym. {days} → days remaining.",
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Renewal Reminder — {{firstName}}</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Your <strong>{{certAcronym}} — {{certTitle}}</strong> certificate expires on <strong>{{expiresAt}}</strong> ({{daysRemaining}} days from now).</p>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:20px 24px;margin:0 0 24px">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr><td style="font-size:13px;color:#64748b;padding:5px 0">PDUs Earned</td><td style="font-size:13px;font-weight:600;text-align:right;padding:5px 0">{{pduEarned}} / {{pduRequired}}</td></tr>
              <tr><td style="font-size:13px;color:#64748b;padding:5px 0">Renewal Fee</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:5px 0">\${{renewalFee}}</td></tr>
            </table>
          </div>
          <p style="margin:0 0 16px;font-size:13px;color:#64748b;line-height:1.6">Complete more prep courses linked to this certification to earn any remaining PDUs, then renew from your portal.</p>
          <div style="text-align:center;margin:24px 0">
            <a href="{{renewLink}}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Review Renewal →</a>
          </div>`),
  },
  {
    key: "certificate_lapsed",
    name: "Certificate Lapsed",
    description: "Sent automatically when a certificate passes its renewal grace period and becomes permanently non-renewable — runs daily at 1 AM UTC.",
    category: "Certificates",
    categoryColor: "amber",
    defaultSubject: "Your {acronym} certificate renewal window has closed",
    variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{expiredAt}}", "{{contactUrl}}"],
    note: "{acronym} → cert acronym.",
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Renewal Window Closed — {{firstName}}</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Your <strong>{{certAcronym}} — {{certTitle}}</strong> certificate expired on {{expiredAt}}, and its renewal window has now closed. It can no longer be renewed through your portal.</p>
          <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:16px 20px;margin:0 0 24px">
            <p style="margin:0;font-size:13px;color:#dc2626;line-height:1.6">To earn this credential again, you'll need to reapply and complete the certification program from the start.</p>
          </div>
          <div style="text-align:center;margin:28px 0">
            <a href="{{contactUrl}}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Contact Us →</a>
          </div>`),
  },
  {
    key: "application_approved",
    name: "Application Approved",
    description: "Sent when an admin approves a certification application.",
    category: "Applications",
    categoryColor: "indigo",
    defaultSubject: "Your {acronym} application has been approved!",
    variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}"],
    note: "{acronym} → cert acronym.",
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Application Approved, {{firstName}}!</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Great news — your application for the <strong>{{certAcronym}}</strong> certification program has been reviewed and approved.</p>
          <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:20px 24px;margin:0 0 24px;text-align:center">
            <p style="margin:0;font-size:22px;font-weight:900;color:#15803d">{{certAcronym}}</p>
            <p style="margin:4px 0 0;font-size:13px;color:#16a34a">{{certTitle}}</p>
            <p style="margin:8px 0 0;font-size:12px;color:#22c55e;font-weight:700;text-transform:uppercase;letter-spacing:1px">Approved ✓</p>
          </div>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">You are now officially enrolled. Log in to your portal to access your study materials and schedule your exam session.</p>
          <div style="text-align:center;margin:28px 0">
            <a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Go to My Portal →</a>
          </div>`),
  },
  {
    key: "application_rejected",
    name: "Application Rejected",
    description: "Sent when an admin rejects a certification application.",
    category: "Applications",
    categoryColor: "indigo",
    defaultSubject: "Update on your {acronym} application",
    variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{reason}}"],
    note: "{acronym} → cert acronym.",
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Application Update — {{firstName}}</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">After careful review, we are unable to approve your application for the <strong>{{certAcronym}} — {{certTitle}}</strong> certification at this time.</p>
          <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:16px 20px;margin:0 0 24px">
            <p style="margin:0 0 4px;font-size:11px;font-weight:700;color:#dc2626;text-transform:uppercase;letter-spacing:0.5px">Reason for Decision</p>
            <p style="margin:0;font-size:13px;color:#7f1d1d;line-height:1.6">{{reason}}</p>
          </div>
          <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6">If you have questions or believe you meet the eligibility requirements, please contact us at <a href="mailto:support@paii.ca" style="color:#3b82f6">support@paii.ca</a>.</p>`),
  },
  {
    key: "affiliate_invite",
    name: "Sales Rep Invite",
    description: "Sent when a sales rep invites someone to join PAII as a student via the affiliate portal.",
    category: "Sales",
    categoryColor: "teal",
    defaultSubject: "{{senderName}} invited you to join PAII",
    variables: ["{{firstName}}", "{{senderName}}", "{{inviteLink}}"],
    note: "{{firstName}} → recipient name, {{senderName}} → rep's full name, {{inviteLink}} → student registration URL with referral code.",
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi {{firstName}},</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6"><strong>{{senderName}}</strong> has personally invited you to join the Professional Artificial Intelligence Institute (PAII) — where professionals earn industry-recognized AI certifications that set them apart.</p>
          <div style="background:linear-gradient(135deg,#fef3c7,#fde68a);border:1px solid #fcd34d;border-radius:12px;padding:20px 24px;margin:0 0 24px;text-align:center">
            <p style="margin:0 0 4px;font-size:13px;font-weight:700;color:#92400e;text-transform:uppercase;letter-spacing:1px">You're Invited</p>
            <p style="margin:0;font-size:15px;color:#78350f;line-height:1.5">Create your free account and start your AI certification journey today.</p>
          </div>
          <div style="text-align:center;margin:32px 0">
            <a href="{{inviteLink}}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px;letter-spacing:0.2px">Create My Account →</a>
          </div>
          <p style="margin:0;font-size:13px;color:#94a3b8;line-height:1.6">This invitation was sent by {{senderName}}. If you didn't expect this email, you can safely ignore it.</p>`),
  },
  {
    key: "affiliate_approved",
    name: "Sales Rep Approved",
    description: "Sent when an admin approves a pending sales rep application, granting them affiliate access.",
    category: "Sales",
    categoryColor: "teal",
    defaultSubject: "You're approved as a PAII Sales Rep",
    variables: ["{{firstName}}", "{{referralCode}}", "{{dashboardLink}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Congratulations, {{firstName}}!</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Your application to become a PAII Sales Rep has been approved. You can now start referring students and earning commission on every certification they purchase.</p>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:20px 24px;margin:0 0 24px;text-align:center">
            <p style="margin:0 0 4px;font-size:13px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:1px">Your Referral Code</p>
            <p style="margin:0;font-size:22px;font-weight:900;color:#0f172a;letter-spacing:1px">{{referralCode}}</p>
          </div>
          <div style="text-align:center;margin:32px 0">
            <a href="{{dashboardLink}}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px;letter-spacing:0.2px">Go to Your Dashboard →</a>
          </div>
          <p style="margin:0;font-size:13px;color:#94a3b8;line-height:1.6">From your dashboard you can share your referral link, track leads, and view your commission earnings.</p>`),
  },
  {
    key: "event_registered",
    name: "Event Registration Confirmed",
    description: "Sent to a guest immediately after they register for an event (free or paid).",
    category: "Events",
    categoryColor: "cyan",
    defaultSubject: "You're registered — {{eventTitle}}",
    variables: ["{{name}}", "{{eventTitle}}", "{{eventDate}}", "{{location}}", "{{meetingLink}}", "{{amountPaid}}", "{{receiptLink}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">You're Registered, {{name}}!</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Your spot for <strong>{{eventTitle}}</strong> is confirmed. Here are the details:</p>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:20px 24px;margin:0 0 24px">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr><td style="font-size:13px;color:#64748b;padding:5px 0">When</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:5px 0">{{eventDate}}</td></tr>
              <tr><td style="font-size:13px;color:#64748b;padding:5px 0">Where</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:5px 0">{{location}}</td></tr>
              <tr><td style="font-size:13px;color:#64748b;padding:5px 0">Meeting Link</td><td style="font-size:13px;text-align:right;padding:5px 0"><a href="{{meetingLink}}" style="color:#3b82f6">Join Session</a></td></tr>
              <tr><td style="font-size:13px;color:#64748b;padding:5px 0">Amount Paid</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:5px 0">{{amountPaid}}</td></tr>
            </table>
          </div>
          <p style="margin:24px 0 0;text-align:center"><a href="{{receiptLink}}" style="display:inline-block;background:#f8fafc;color:#0f172a;text-decoration:none;font-size:14px;font-weight:600;padding:12px 28px;border-radius:10px;border:1px solid #e2e8f0">View Receipt →</a></p>
          <p style="margin:24px 0 0;font-size:13px;color:#94a3b8;line-height:1.6">We'll send any updates about this event to this email address. See you there!</p>`),
  },
  {
    key: "event_announcement",
    name: "Event Announcement",
    description: "Sent to every active student when an admin broadcasts an event from the Events tab.",
    category: "Events",
    categoryColor: "cyan",
    defaultSubject: "New event — {{eventTitle}}",
    variables: ["{{firstName}}", "{{eventTitle}}", "{{eventDate}}", "{{eventSummary}}", "{{registerUrl}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Hi {{firstName}},</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">We're hosting a new event you might be interested in:</p>
          <div style="background:linear-gradient(135deg,#fef3c7,#fde68a);border:1px solid #fcd34d;border-radius:12px;padding:24px;margin:0 0 24px">
            <p style="margin:0 0 6px;font-size:19px;font-weight:900;color:#78350f">{{eventTitle}}</p>
            <p style="margin:0 0 10px;font-size:13px;color:#92400e">{{eventDate}}</p>
            <p style="margin:0;font-size:14px;color:#78350f;line-height:1.5">{{eventSummary}}</p>
          </div>
          <div style="text-align:center;margin:32px 0">
            <a href="{{registerUrl}}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px;letter-spacing:0.2px">Register Now →</a>
          </div>`),
  },
  {
    key: "exam_exemption_granted",
    name: "Exam Exemption Granted",
    description: "Sent to a student when an admin grants them a direct exam exemption.",
    category: "Certificates",
    categoryColor: "amber",
    defaultSubject: "Exam exemption granted — {{certAcronym}}",
    variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{reason}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">You're exempt from the exam</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, you've been exempted from the examination requirement for <strong>{{certTitle}}</strong>.</p>
          <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:16px 20px;margin:0 0 24px">
            <table width="100%" cellpadding="0" cellspacing="0"><tr><td style="font-size:13px;color:#64748b;padding:4px 0">Reason</td><td style="font-size:13px;color:#15803d;font-weight:600;text-align:right;padding:4px 0">{{reason}}</td></tr></table>
          </div>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">View My Progress →</a></div>`),
  },
  {
    key: "exam_exemption_revoked",
    name: "Exam Exemption Revoked",
    description: "Sent to a student when an admin revokes a previously-granted exam exemption.",
    category: "Certificates",
    categoryColor: "amber",
    defaultSubject: "Exam exemption update — {{certAcronym}}",
    variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Exam exemption update</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your previous exam exemption for <strong>{{certTitle}}</strong> has been revoked. You'll need to pass the examination to complete this certification.</p>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">View My Progress →</a></div>`),
  },
  {
    key: "certification_fee_waived",
    name: "Certification Fee Waived",
    description: "Sent to a student when an admin waives their certification fee.",
    category: "Certificates",
    categoryColor: "amber",
    defaultSubject: "Certification fee waived — {{certAcronym}}",
    variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{reason}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Your certification fee has been waived</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your certification fee for <strong>{{certTitle}}</strong> has been waived — no payment is required.</p>
          <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:16px 20px;margin:0 0 24px">
            <table width="100%" cellpadding="0" cellspacing="0"><tr><td style="font-size:13px;color:#64748b;padding:4px 0">Reason</td><td style="font-size:13px;color:#15803d;font-weight:600;text-align:right;padding:4px 0">{{reason}}</td></tr></table>
          </div>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">View My Progress →</a></div>`),
  },
  {
    key: "certification_fee_waiver_removed",
    name: "Certification Fee Waiver Removed",
    description: "Sent to a student when an admin removes a previously-applied fee waiver.",
    category: "Certificates",
    categoryColor: "amber",
    defaultSubject: "Certification fee waiver update — {{certAcronym}}",
    variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Certification fee waiver update</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, the fee waiver previously applied to your <strong>{{certTitle}}</strong> certification has been removed. The certification fee is now required before your certificate can be issued.</p>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">View My Progress →</a></div>`),
  },
  {
    key: "certification_payment_marked_paid",
    name: "Certification Payment Marked Paid",
    description: "Sent to a student when an admin manually marks their certification fee as paid.",
    category: "Certificates",
    categoryColor: "amber",
    defaultSubject: "Payment confirmed — {{certAcronym}}",
    variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Payment confirmed</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your certification fee for <strong>{{certTitle}}</strong> has been recorded as paid.</p>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">View My Progress →</a></div>`),
  },
  {
    key: "account_deactivated",
    name: "Account Deactivated",
    description: "Sent to a user when an admin disables their account.",
    category: "Account",
    categoryColor: "blue",
    defaultSubject: "Your PAII account has been disabled",
    variables: ["{{firstName}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Your account has been disabled</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, an administrator has disabled your PAII account. You won't be able to sign in until it's re-enabled. If you believe this is a mistake, contact support.</p>
          <div style="text-align:center;margin:28px 0"><a href="https://paii.ca/contact" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Contact Support →</a></div>`),
  },
  {
    key: "account_reactivated",
    name: "Account Reactivated",
    description: "Sent to a user when an admin re-enables their account.",
    category: "Account",
    categoryColor: "blue",
    defaultSubject: "Your PAII account has been re-enabled",
    variables: ["{{firstName}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Your account is active again</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your PAII account has been re-enabled. You can sign back in whenever you're ready.</p>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Sign In →</a></div>`),
  },
  {
    key: "role_changed",
    name: "Account Role Changed",
    description: "Sent to a user when their account role changes (promotions other than Professor, which has its own email).",
    category: "Account",
    categoryColor: "blue",
    defaultSubject: "Your PAII account role has changed",
    variables: ["{{firstName}}", "{{roleLabel}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Your account role has changed</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your PAII account role has been updated to <strong>{{roleLabel}}</strong>.</p>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Sign In →</a></div>`),
  },
  {
    key: "course_waiver_granted",
    name: "Required Course Waived",
    description: "Sent to a student when an admin waives a required prep course for their certification exam.",
    category: "Courses",
    categoryColor: "violet",
    defaultSubject: "A required course has been waived for you",
    variables: ["{{firstName}}", "{{courseTitle}}", "{{certTitle}}", "{{reason}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">A required course has been waived</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, you no longer need to complete <strong>{{courseTitle}}</strong> as a prerequisite for your <strong>{{certTitle}}</strong> exam.</p>
          <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:16px 20px;margin:0 0 24px">
            <table width="100%" cellpadding="0" cellspacing="0"><tr><td style="font-size:13px;color:#64748b;padding:4px 0">Reason</td><td style="font-size:13px;color:#15803d;font-weight:600;text-align:right;padding:4px 0">{{reason}}</td></tr></table>
          </div>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">View My Progress →</a></div>`),
  },
  {
    key: "instructor_assigned",
    name: "Instructor Assigned",
    description: "Sent to a professor when they're assigned to teach a course.",
    category: "Courses",
    categoryColor: "violet",
    defaultSubject: "You've been assigned to a course",
    variables: ["{{firstName}}", "{{courseTitle}}", "{{role}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">You've been assigned to a course</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, you've been assigned as {{role}} on <strong>{{courseTitle}}</strong>.</p>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Go to Dashboard →</a></div>`),
  },
  {
    key: "instructor_removed",
    name: "Instructor Removed",
    description: "Sent to a professor when they're removed as an instructor from a course.",
    category: "Courses",
    categoryColor: "violet",
    defaultSubject: "Instructor update",
    variables: ["{{firstName}}", "{{courseTitle}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Instructor assignment update</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, you've been removed as an instructor from <strong>{{courseTitle}}</strong>.</p>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Go to Dashboard →</a></div>`),
  },
  {
    key: "organization_admin_welcome",
    name: "Organization Admin Welcome",
    description: "Sent to a newly-provisioned organization admin when PAII staff creates their org account.",
    category: "Institutions",
    categoryColor: "pink",
    defaultSubject: "Your PAII organization account is ready",
    variables: ["{{firstName}}", "{{orgName}}", "{{link}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Your PAII organization account is ready</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your organization, <strong>{{orgName}}</strong>, has been set up on PAII. A separate email with password setup instructions is on its way — once that's done, you can manage your team from the organization portal.</p>
          <div style="text-align:center;margin:28px 0"><a href="{{link}}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Go to Org Portal →</a></div>`),
  },
  {
    key: "institution_membership_revoked",
    name: "Institution Membership Revoked",
    description: "Sent to a student when their institution membership is removed.",
    category: "Institutions",
    categoryColor: "pink",
    defaultSubject: "Your institution access has changed",
    variables: ["{{firstName}}", "{{institutionName}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Your institution access has changed</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your membership with <strong>{{institutionName}}</strong> has been removed, and any Access Pass benefits tied to it no longer apply. Courses and certifications you've already paid for individually are unaffected.</p>
          <div style="text-align:center;margin:28px 0"><a href="https://paii.ca/contact" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Contact Support →</a></div>`),
  },
  {
    key: "institution_completion_rejected",
    name: "Institution Completion Rejected",
    description: "Sent to a student when PAII sends their institution-confirmed completion back for revision.",
    category: "Institutions",
    categoryColor: "pink",
    defaultSubject: "Update on your completion review",
    variables: ["{{firstName}}", "{{certTitle}}", "{{certAcronym}}", "{{reason}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Update on your completion review</p>
          <p style="margin:0 0 16px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, PAII reviewed your institution's confirmation of your completion of <strong>{{certTitle}}</strong> and sent it back for revision.</p>
          <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:12px;padding:16px 20px;margin:0 0 24px">
            <p style="margin:0;font-size:13px;font-weight:700;color:#92400e">Reason</p>
            <p style="margin:6px 0 0;font-size:14px;color:#78350f">{{reason}}</p>
          </div>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">View My Progress →</a></div>`),
  },
  {
    key: "institution_seat_activated",
    name: "Institution Seat Activated",
    description: "Sent to a student when their institution Access Pass seat becomes active.",
    category: "Institutions",
    categoryColor: "pink",
    defaultSubject: "Your PAII access is now active",
    variables: ["{{firstName}}", "{{institutionName}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Your PAII access is now active</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your Access Pass seat through <strong>{{institutionName}}</strong> is now active — you have free access to PAII's own course catalog.</p>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Start Learning →</a></div>`),
  },
  {
    key: "affiliate_commission_earned",
    name: "Affiliate Commission Earned",
    description: "Sent to an affiliate/sales rep when a referral converts into a commission.",
    category: "Sales",
    categoryColor: "teal",
    defaultSubject: "You just earned a commission!",
    variables: ["{{firstName}}", "{{amount}}", "{{itemName}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">You just earned a commission!</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, someone used your referral to purchase <strong>{{itemName}}</strong> — nice work.</p>
          <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:16px 20px;margin:0 0 24px">
            <table width="100%" cellpadding="0" cellspacing="0"><tr><td style="font-size:13px;color:#64748b;padding:4px 0">Commission Earned</td><td style="font-size:18px;color:#15803d;font-weight:900;text-align:right;padding:4px 0">{{amount}}</td></tr></table>
          </div>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">View My Commissions →</a></div>`),
  },
  {
    key: "affiliate_commission_paid",
    name: "Affiliate Commission Paid",
    description: "Sent to an affiliate/sales rep when their commission payout is processed.",
    category: "Sales",
    categoryColor: "teal",
    defaultSubject: "Your commission payout is on its way",
    variables: ["{{firstName}}", "{{amount}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Your commission payout is on its way</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your commission payout has been processed.</p>
          <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:16px 20px;margin:0 0 24px">
            <table width="100%" cellpadding="0" cellspacing="0"><tr><td style="font-size:13px;color:#64748b;padding:4px 0">Amount Paid</td><td style="font-size:18px;color:#15803d;font-weight:900;text-align:right;padding:4px 0">{{amount}}</td></tr></table>
          </div>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">View My Commissions →</a></div>`),
  },
  {
    key: "affiliate_new_lead",
    name: "Affiliate New Lead",
    description: "Sent to an affiliate/sales rep when someone registers using their referral link.",
    category: "Sales",
    categoryColor: "teal",
    defaultSubject: "You have a new referral lead",
    variables: ["{{firstName}}", "{{leadName}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">You have a new lead</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, <strong>{{leadName}}</strong> just signed up using your referral link.</p>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">View My Leads →</a></div>`),
  },
  {
    key: "lab_sandbox_activated",
    name: "Lab Sandbox Activated",
    description: "Sent to a student when their Cloud Sandbox subscription activates.",
    category: "Labs",
    categoryColor: "orange",
    defaultSubject: "Your Cloud Sandbox access is active",
    variables: ["{{firstName}}", "{{expiresAt}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Your Cloud Sandbox access is active</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, you now have full access to the PAII Cloud Sandbox — a live coding environment for your hands-on lab exercises.</p>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px 20px;margin:0 0 24px">
            <table width="100%" cellpadding="0" cellspacing="0"><tr><td style="font-size:13px;color:#64748b;padding:4px 0">Renews/Expires</td><td style="font-size:13px;color:#0f172a;font-weight:600;text-align:right;padding:4px 0">{{expiresAt}}</td></tr></table>
          </div>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Open the Sandbox →</a></div>`),
  },
  {
    key: "lab_sandbox_expiring",
    name: "Lab Sandbox Expiring Soon",
    description: "Sent to a student a few days before their Cloud Sandbox subscription renews or expires.",
    category: "Labs",
    categoryColor: "orange",
    defaultSubject: "Your Cloud Sandbox access expires soon",
    variables: ["{{firstName}}", "{{expiresAt}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Your Cloud Sandbox access expires soon</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your Cloud Sandbox subscription is set to renew or expire soon. Make sure your payment method is up to date to avoid losing access.</p>
          <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:12px;padding:16px 20px;margin:0 0 24px">
            <table width="100%" cellpadding="0" cellspacing="0"><tr><td style="font-size:13px;color:#92400e;padding:4px 0">Expires</td><td style="font-size:13px;color:#78350f;font-weight:600;text-align:right;padding:4px 0">{{expiresAt}}</td></tr></table>
          </div>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Manage Subscription →</a></div>`),
  },
  {
    key: "lab_sandbox_cancelled",
    name: "Lab Sandbox Cancelled",
    description: "Sent to a student when their Cloud Sandbox subscription ends (cancelled or payment failed).",
    category: "Labs",
    categoryColor: "orange",
    defaultSubject: "Your Cloud Sandbox subscription has ended",
    variables: ["{{firstName}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Your Cloud Sandbox subscription has ended</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your Cloud Sandbox subscription has been cancelled and access has ended. You can resubscribe anytime.</p>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Resubscribe →</a></div>`),
  },
  {
    key: "exam_session_cancelled",
    name: "Exam Session Cancelled",
    description: "Sent to every student with a confirmed booking when an admin cancels a scheduled exam session.",
    category: "Exams",
    categoryColor: "purple",
    defaultSubject: "Your exam session was cancelled",
    variables: ["{{firstName}}", "{{certTitle}}", "{{scheduledAt}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Your exam session was cancelled</p>
          <p style="margin:0 0 16px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your booked exam session for <strong>{{certTitle}}</strong> has been cancelled by PAII. You'll need to book a new session — sorry for the inconvenience.</p>
          <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:16px 20px;margin:0 0 24px">
            <table width="100%" cellpadding="0" cellspacing="0"><tr><td style="font-size:13px;color:#64748b;padding:4px 0">Original Date</td><td style="font-size:13px;color:#991b1b;font-weight:600;text-align:right;padding:4px 0">{{scheduledAt}}</td></tr></table>
          </div>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">Rebook My Exam →</a></div>`),
  },
  {
    key: "exam_session_rescheduled",
    name: "Exam Session Rescheduled",
    description: "Sent to every student with a confirmed booking when an admin reschedules a scheduled exam session.",
    category: "Exams",
    categoryColor: "purple",
    defaultSubject: "Your exam session was rescheduled",
    variables: ["{{firstName}}", "{{certTitle}}", "{{oldDate}}", "{{newDate}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Your exam session was rescheduled</p>
          <p style="margin:0 0 16px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your booked exam session for <strong>{{certTitle}}</strong> has been moved to a new date/time.</p>
          <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:12px;padding:16px 20px;margin:0 0 24px">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr><td style="font-size:13px;color:#92400e;padding:4px 0">Previous Date</td><td style="font-size:13px;color:#78350f;font-weight:600;text-align:right;padding:4px 0">{{oldDate}}</td></tr>
              <tr><td style="font-size:13px;color:#92400e;padding:4px 0">New Date</td><td style="font-size:13px;color:#78350f;font-weight:600;text-align:right;padding:4px 0">{{newDate}}</td></tr>
            </table>
          </div>
          <div style="text-align:center;margin:28px 0"><a href="#" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">View My Booking →</a></div>`),
  },
  {
    key: "program_certificate_issued",
    name: "Program Certificate Issued",
    description: "Sent to a student when they complete a Program and earn their program certificate.",
    category: "Programs",
    categoryColor: "rose",
    defaultSubject: "Congratulations — you've completed your program!",
    variables: ["{{firstName}}", "{{programTitle}}", "{{certNumber}}", "{{verificationUrl}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Congratulations on completing your program!</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, you've successfully completed <strong>{{programTitle}}</strong> and earned your program certificate.</p>
          <div style="background:linear-gradient(135deg,#fef3c7,#fde68a);border:1px solid #fcd34d;border-radius:12px;padding:16px 20px;margin:0 0 24px;text-align:center">
            <p style="margin:0;font-size:12px;color:#92400e;letter-spacing:1px">CERTIFICATE NO. {{certNumber}}</p>
          </div>
          <div style="text-align:center;margin:28px 0"><a href="{{verificationUrl}}" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 36px;border-radius:12px">View My Certificate →</a></div>`),
  },
  {
    key: "membership_welcome",
    name: "Membership Welcome",
    description: "Sent when a student's PAII membership becomes active — paid or complimentary.",
    category: "Membership",
    categoryColor: "teal",
    defaultSubject: "Welcome to PAII Membership — {{planName}}",
    variables: ["{{firstName}}", "{{planName}}", "{{membershipNumber}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Welcome to PAII Membership!</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your <strong>{{planName}}</strong> membership is now active. You now have access to your plan's benefits, discounts, and free courses.</p>
          <div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:12px;padding:16px 20px;margin:0 0 24px;text-align:center">
            <p style="margin:0;font-size:12px;color:#0f766e;letter-spacing:1px">MEMBERSHIP ID {{membershipNumber}}</p>
          </div>`),
  },
  {
    key: "membership_payment_confirmation",
    name: "Membership Payment Confirmation",
    description: "Sent when a student's membership payment is confirmed (initial or recurring renewal).",
    category: "Membership",
    categoryColor: "teal",
    defaultSubject: "Payment confirmed — PAII Membership",
    variables: ["{{firstName}}", "{{planName}}", "{{amount}}", "{{currency}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Payment confirmed</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, we've received your payment for your <strong>{{planName}}</strong> membership.</p>`),
  },
  {
    key: "membership_complimentary_granted",
    name: "Membership Complimentary Granted",
    description: "Sent when an admin grants a student a free (complimentary) membership.",
    category: "Membership",
    categoryColor: "teal",
    defaultSubject: "You've been granted PAII Membership — {{planName}}",
    variables: ["{{firstName}}", "{{planName}}", "{{membershipNumber}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">You've been granted a complimentary PAII Membership</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, PAII has granted you a complimentary <strong>{{planName}}</strong> membership — no payment required.</p>
          <div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:12px;padding:16px 20px;margin:0 0 24px;text-align:center">
            <p style="margin:0;font-size:12px;color:#0f766e;letter-spacing:1px">MEMBERSHIP ID {{membershipNumber}}</p>
          </div>`),
  },
  {
    key: "membership_expiration_reminder",
    name: "Membership Expiration Reminder",
    description: "Sent ~7 days before an active membership expires.",
    category: "Membership",
    categoryColor: "teal",
    defaultSubject: "Your PAII Membership expires soon",
    variables: ["{{firstName}}", "{{planName}}", "{{expiresAt}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Your PAII Membership is expiring soon</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your <strong>{{planName}}</strong> membership will expire on <strong>{{expiresAt}}</strong>. Renew to keep your benefits active.</p>`),
  },
  {
    key: "membership_expired",
    name: "Membership Expired",
    description: "Sent when a membership's expiration date has passed.",
    category: "Membership",
    categoryColor: "teal",
    defaultSubject: "Your PAII Membership has expired",
    variables: ["{{firstName}}", "{{planName}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Your PAII Membership has expired</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your <strong>{{planName}}</strong> membership has expired. Your membership benefits are no longer active — courses and certificates you already have remain yours.</p>`),
  },
  {
    key: "membership_renewal_confirmation",
    name: "Membership Renewal Confirmation",
    description: "Sent when a recurring membership successfully renews.",
    category: "Membership",
    categoryColor: "teal",
    defaultSubject: "Your PAII Membership has been renewed",
    variables: ["{{firstName}}", "{{planName}}", "{{newExpiresAt}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Your PAII Membership has been renewed</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your <strong>{{planName}}</strong> membership has been renewed through <strong>{{newExpiresAt}}</strong>.</p>`),
  },
  {
    key: "membership_cancellation",
    name: "Membership Cancellation",
    description: "Sent when a membership is cancelled or revoked.",
    category: "Membership",
    categoryColor: "teal",
    defaultSubject: "Your PAII Membership has been cancelled",
    variables: ["{{firstName}}", "{{planName}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Your PAII Membership has been cancelled</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your <strong>{{planName}}</strong> membership has been cancelled. Courses and certificates you already have remain yours.</p>`),
  },
  {
    key: "membership_upgrade",
    name: "Membership Upgrade",
    description: "Sent when an admin moves a student's membership to a different plan.",
    category: "Membership",
    categoryColor: "teal",
    defaultSubject: "Your PAII Membership has been upgraded",
    variables: ["{{firstName}}", "{{oldPlanName}}", "{{newPlanName}}"],
    defaultHtml: emailShell(`          <p style="margin:0 0 8px;font-size:24px;font-weight:900;color:#0f172a">Your PAII Membership has been upgraded</p>
          <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.6">Hi {{firstName}}, your membership has been upgraded from <strong>{{oldPlanName}}</strong> to <strong>{{newPlanName}}</strong>.</p>`),
  },
];

// ─── Category styling ─────────────────────────────────────────────────────────

const CATEGORY_STYLES: Record<string, { border: string; chip: string }> = {
  blue:    { border: "border-l-blue-400",    chip: "bg-blue-50 text-blue-600 border-blue-200" },
  green:   { border: "border-l-green-400",   chip: "bg-green-50 text-green-600 border-green-200" },
  emerald: { border: "border-l-emerald-400", chip: "bg-emerald-50 text-emerald-600 border-emerald-200" },
  amber:   { border: "border-l-amber-400",   chip: "bg-amber-50 text-amber-700 border-amber-200" },
  purple:  { border: "border-l-purple-400",  chip: "bg-purple-50 text-purple-600 border-purple-200" },
  red:     { border: "border-l-red-400",     chip: "bg-red-50 text-red-600 border-red-200" },
  indigo:  { border: "border-l-indigo-400",  chip: "bg-indigo-50 text-indigo-600 border-indigo-200" },
  teal:    { border: "border-l-teal-400",    chip: "bg-teal-50 text-teal-600 border-teal-200" },
  cyan:    { border: "border-l-cyan-400",    chip: "bg-cyan-50 text-cyan-600 border-cyan-200" },
  violet:  { border: "border-l-violet-400",  chip: "bg-violet-50 text-violet-600 border-violet-200" },
  pink:    { border: "border-l-pink-400",    chip: "bg-pink-50 text-pink-600 border-pink-200" },
  orange:  { border: "border-l-orange-400",  chip: "bg-orange-50 text-orange-600 border-orange-200" },
  rose:    { border: "border-l-rose-400",    chip: "bg-rose-50 text-rose-600 border-rose-200" },
};

// ─── API helper ───────────────────────────────────────────────────────────────

function settingsFetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r: any) => r.data ?? r);
}

// ─── Template card ────────────────────────────────────────────────────────────

interface CardProps {
  tpl: TemplateDef;
  subject: string;
  enabled: boolean;
  customHtml: string;
  expanded: boolean;
  onToggleExpand: () => void;
  onSubjectChange: (v: string) => void;
  onEnabledChange: (v: boolean) => void;
  onHtmlChange: (v: string) => void;
  onSendTest: () => void;
  testing: boolean;
}

function TemplateCard({ tpl, subject, enabled, customHtml, expanded, onToggleExpand, onSubjectChange, onEnabledChange, onHtmlChange, onSendTest, testing }: CardProps) {
  const fieldId = useId();
  const [showEditor, setShowEditor] = useState(false);
  const [mode, setMode] = useState<"code" | "visual" | "preview">("preview");

  const hasCustomHtml = customHtml.trim().length > 0;
  const hasCustomSubject = subject.trim().length > 0;
  const editorValue = hasCustomHtml ? customHtml : tpl.defaultHtml;
  const categoryStyle = CATEGORY_STYLES[tpl.categoryColor] ?? CATEGORY_STYLES.blue;
  const bodyFragment = extractBody(editorValue);
  const bodyHasRichMarkup = !!bodyFragment && EMAIL_BODY_HAS_RICH_MARKUP.test(bodyFragment);

  return (
    <div className={`card overflow-hidden border-l-4 transition-colors ${categoryStyle.border} ${!enabled ? "opacity-60" : ""}`}>
      {/* Header — always visible, click to expand/collapse */}
      <div
        role="button"
        tabIndex={0}
        onClick={onToggleExpand}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggleExpand(); } }}
        className="w-full p-5 flex items-start justify-between gap-4 text-left hover:bg-slate-50/60 transition-colors cursor-pointer"
      >
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <ChevronRight size={15} className={`text-slate-300 shrink-0 mt-1.5 transition-transform ${expanded ? "rotate-90" : ""}`} />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border uppercase tracking-wide ${categoryStyle.chip}`}>
                {tpl.category}
              </span>
              {(hasCustomHtml || hasCustomSubject) && (
                <span className="flex items-center gap-1 text-[10px] font-bold text-purple-600 bg-purple-50 border border-purple-200 px-1.5 py-0.5 rounded uppercase tracking-wide">
                  <PencilLine size={9} /> Custom
                </span>
              )}
            </div>
            <h2 className="font-semibold text-navy-900 text-sm">{tpl.name}</h2>
            <p className="text-xs text-slate-400 leading-relaxed mt-0.5">{tpl.description}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={onSendTest}
            disabled={testing}
            className="flex items-center gap-1.5 text-xs font-semibold text-navy-600 hover:text-navy-800 border border-slate-200 hover:border-navy-300 rounded-lg px-2.5 py-1.5 transition-colors disabled:opacity-50"
            title="Send this template with sample data to your own inbox"
          >
            {testing ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
            Test
          </button>
          <button
            type="button"
            onClick={() => onEnabledChange(!enabled)}
            className="transition-opacity hover:opacity-80"
            title={enabled ? "Disable this email" : "Enable this email"}
          >
            {enabled
              ? <ToggleRight size={30} className="text-green-500" />
              : <ToggleLeft size={30} className="text-slate-300" />}
          </button>
        </div>
      </div>

      {!expanded && !enabled && (
        <div className="px-5 pb-4 -mt-2">
          <p className="text-xs text-amber-600 font-medium pl-[27px]">Disabled — will not be sent.</p>
        </div>
      )}

      {expanded && (
      <div className="px-5 pb-5 pl-[52px] space-y-4 border-t border-slate-100 pt-4">
        {/* Subject line */}
        <div>
          <label htmlFor={`${fieldId}-subject-line`} className="block text-xs font-semibold text-slate-700 mb-1.5">Subject Line</label>
          <input
            id={`${fieldId}-subject-line`}
            type="text"
            value={subject}
            onChange={(e) => onSubjectChange(e.target.value)}
            placeholder={tpl.defaultSubject}
            className="input-base"
          />
          <p className="text-xs text-slate-400 mt-1.5">
            {tpl.note && <span>{tpl.note} </span>}Leave blank to use the default.
          </p>
        </div>

        {/* Variables */}
        {tpl.variables && (
          <div className="flex flex-wrap gap-1.5 items-center">
            <Tag size={11} className="text-slate-400" />
            {tpl.variables.map((v) => (
              <code key={v} className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-mono">{v}</code>
            ))}
          </div>
        )}

        {/* HTML editor section */}
        <div>
          <button
            type="button"
            onClick={() => setShowEditor(!showEditor)}
            className="flex items-center gap-2 text-xs font-semibold text-navy-600 hover:text-navy-800 transition-colors"
          >
            <Code2 size={14} />
            {showEditor ? "Hide HTML Editor" : "Edit HTML Template"}
            {showEditor ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>

          {showEditor && (
            <div className="mt-3 space-y-3">
              {/* Toolbar */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1">
                  <button
                    type="button"
                    onClick={() => setMode("code")}
                    className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-md transition-colors ${mode === "code" ? "bg-white text-navy-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
                  >
                    <Code2 size={12} /> Code
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("visual")}
                    disabled={!bodyFragment}
                    title={bodyFragment ? undefined : "Visual editing needs the standard email shell — this template's structure couldn't be matched"}
                    className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-md transition-colors disabled:opacity-40 ${mode === "visual" ? "bg-white text-navy-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
                  >
                    <LayoutGrid size={12} /> Visual
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("preview")}
                    className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-md transition-colors ${mode === "preview" ? "bg-white text-navy-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
                  >
                    <Eye size={12} /> Preview
                  </button>
                </div>
                {hasCustomHtml && (
                  <button
                    type="button"
                    onClick={() => onHtmlChange("")}
                    className="flex items-center gap-1 text-xs text-red-500 hover:text-red-700 font-medium transition-colors"
                  >
                    <RefreshCw size={11} /> Reset to default
                  </button>
                )}
              </div>

              {/* Preview (iframe), visual body editor, or full code editor */}
              {mode === "preview" ? (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="bg-slate-50 px-3 py-1.5 text-xs text-slate-500 font-medium border-b border-slate-200 flex items-center gap-1.5">
                    <Eye size={11} />
                    Full email preview — header, body &amp; footer all editable in Code view
                  </div>
                  <iframe
                    srcDoc={fillPreviewSamples(editorValue, tpl.variables)}
                    title={`Preview: ${tpl.name}`}
                    className="w-full border-0 block"
                    style={{ height: 560, background: "#f7f8fa" }}
                  />
                </div>
              ) : mode === "visual" ? (
                <div className="space-y-2">
                  {bodyHasRichMarkup && (
                    <div className="flex items-start gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                      <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                      <span>This template's message has a styled button, table, or box that plain text formatting can't show. Editing here is fine for wording — but saving from this view will strip that styling. Use Code mode to change layout or button styles.</span>
                    </div>
                  )}
                  <RichTextEditor
                    value={bodyFragment ?? ""}
                    onChange={(html: string) => onHtmlChange(injectBody(editorValue, html))}
                    placeholder="Write the email message…"
                    minHeight={200}
                  />
                  <p className="text-xs text-slate-400">
                    Editing just the message — the branded header and footer stay as-is. Switch to Code mode to change layout, buttons, or the header/footer.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl overflow-hidden border border-slate-200">
                  <MonacoEditor
                    height="480px"
                    language="html"
                    theme="vs-dark"
                    value={editorValue}
                    onChange={(val: string | undefined) => onHtmlChange(val ?? "")}
                    options={{
                      minimap: { enabled: false },
                      fontSize: 12,
                      lineNumbers: "on",
                      scrollBeyondLastLine: false,
                      wordWrap: "on",
                      padding: { top: 12, bottom: 12 },
                      folding: true,
                    }}
                  />
                </div>
              )}

              <p className="text-xs text-slate-400">
                The editor contains the <strong>complete email HTML</strong> — you can edit the header, body, and footer freely.
                Use <code className="bg-slate-100 px-1 rounded font-mono text-xs">{`{{variable}}`}</code> placeholders for dynamic values.
                {hasCustomHtml ? " Click \"Reset to default\" to restore the original template." : " Your changes will override the system default when saved."}
              </p>
            </div>
          )}
        </div>

        {/* Disabled notice */}
        {!enabled && (
          <div className="px-3 py-2 bg-amber-50 border border-amber-200 rounded-xl">
            <p className="text-xs text-amber-700 font-medium">This email is disabled and will not be sent.</p>
          </div>
        )}
      </div>
      )}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function EmailTemplatesPage() {
  const { accessToken } = useAuthStore();

  const { data: settings, mutate: mutateSettings } = useSWR(
    accessToken ? ["/site-settings", accessToken] : null,
    ([url, t]) => settingsFetcher(url, t),
  );

  const [subjects,   setSubjects]   = useState<Record<string, string>>({});
  const [enabled,    setEnabled]    = useState<Record<string, boolean>>({});
  const [customHtml, setCustomHtml] = useState<Record<string, string>>({});
  const [expanded,   setExpanded]   = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [testingKey, setTestingKey] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState<string | null>(null);

  async function sendTest(key: string) {
    setTestingKey(key);
    try {
      const r = await api.post<{ sent: boolean; reason?: string }>(`/mail/templates/${key}/test-send`, {}, accessToken!);
      const result = (r as any).data ?? r;
      if (result.sent) toast.success("Test email sent — check your inbox");
      else toast.error(`Not sent: ${result.reason ?? "unknown error"}`);
    } catch (err: any) {
      toast.error(err.message ?? "Failed to send test email");
    } finally {
      setTestingKey(null);
    }
  }

  useEffect(() => {
    if (!settings) return;
    const s: Record<string, string> = {};
    const e: Record<string, boolean> = {};
    const h: Record<string, string> = {};
    const x: Record<string, boolean> = {};
    TEMPLATES.forEach((t) => {
      s[t.key] = settings[`email_tpl_${t.key}_subject`] ?? "";
      e[t.key] = settings[`email_tpl_${t.key}_enabled`] !== "false";
      h[t.key] = settings[`email_tpl_${t.key}_html`] ?? "";
      // Auto-expand templates that have already been customized, so overrides are never hidden.
      x[t.key] = s[t.key].trim().length > 0 || h[t.key].trim().length > 0;
    });
    setSubjects(s);
    setEnabled(e);
    setCustomHtml(h);
    setExpanded(x);
  }, [settings]);

  const categoryCounts = TEMPLATES.reduce<Record<string, number>>((acc, t) => {
    acc[t.category] = (acc[t.category] ?? 0) + 1;
    return acc;
  }, {});

  const filteredTemplates = TEMPLATES.filter((t) => {
    if (activeCategory && t.category !== activeCategory) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q) || t.key.toLowerCase().includes(q);
  });

  async function saveAll(ev: React.FormEvent) {
    ev.preventDefault();
    setSaving(true);
    try {
      const body: Record<string, string> = {};
      TEMPLATES.forEach((t) => {
        body[`email_tpl_${t.key}_subject`] = subjects[t.key] ?? "";
        body[`email_tpl_${t.key}_enabled`] = enabled[t.key] !== false ? "true" : "false";
        body[`email_tpl_${t.key}_html`]    = customHtml[t.key] ?? "";
      });
      await api.patch("/site-settings", body, accessToken!);
      await mutateSettings();
      toast.success("Email templates saved");
    } catch (err: any) {
      toast.error(err.message ?? "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  const allExpanded = filteredTemplates.length > 0 && filteredTemplates.every((t) => expanded[t.key]);

  function toggleExpandAll() {
    const next = !allExpanded;
    setExpanded((prev) => {
      const copy = { ...prev };
      filteredTemplates.forEach((t) => { copy[t.key] = next; });
      return copy;
    });
  }

  return (
    <div className="p-8 max-w-4xl mx-auto space-y-6">
      {/* Page header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Mail size={20} className="text-navy-600" />
            <h1 className="text-2xl font-display font-black text-navy-900">Email Templates</h1>
          </div>
          <p className="text-slate-500 text-sm">Manage subjects, enable/disable, and edit the full HTML for each transactional email — including the header and footer.</p>
        </div>
        <Link href="/settings/apis" className="shrink-0 flex items-center gap-1.5 text-xs font-semibold text-navy-600 hover:text-navy-800 border border-slate-200 hover:border-navy-300 rounded-lg px-3 py-2 transition-colors">
          FROM address &amp; Resend key <ArrowUpRight size={12} />
        </Link>
      </div>

      {/* Search + category filter — the actual way admins will find one template among many */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search templates by name or description…"
              className="input-base !pl-9 !pr-8"
            />
            {search && (
              <button type="button" onClick={() => setSearch("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-300 hover:text-slate-500">
                <X size={14} />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={toggleExpandAll}
            className="shrink-0 text-xs font-semibold text-slate-500 hover:text-navy-700 border border-slate-200 hover:border-navy-300 rounded-lg px-3 py-2.5 transition-colors whitespace-nowrap"
          >
            {allExpanded ? "Collapse all" : "Expand all"}
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 items-center">
          <button
            type="button"
            onClick={() => setActiveCategory(null)}
            className={`text-[10px] font-bold px-2 py-0.5 rounded border uppercase tracking-wide transition-colors ${
              activeCategory === null ? "bg-navy-900 text-white border-navy-900" : "bg-slate-50 text-slate-500 border-slate-200 hover:border-slate-300"
            }`}
          >
            All ({TEMPLATES.length})
          </button>
          {Object.entries({ Account: "blue", Enrollment: "emerald", Payments: "green", Exams: "purple", Certificates: "amber", Applications: "indigo", Sales: "teal", Events: "cyan" }).map(([label, color]) => (
            <button
              key={label}
              type="button"
              onClick={() => setActiveCategory(activeCategory === label ? null : label)}
              className={`text-[10px] font-bold px-2 py-0.5 rounded border uppercase tracking-wide transition-colors ${
                activeCategory === label ? `${CATEGORY_STYLES[color].chip} ring-1 ring-offset-1` : "bg-slate-50 text-slate-400 border-slate-200 hover:border-slate-300"
              }`}
            >
              {label} ({categoryCounts[label] ?? 0})
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={saveAll} className="space-y-3">
        {filteredTemplates.length === 0 && (
          <div className="card p-8 text-center">
            <p className="text-sm text-slate-500">No templates match your search.</p>
          </div>
        )}

        {filteredTemplates.map((tpl) => (
          <TemplateCard
            key={tpl.key}
            tpl={tpl}
            subject={subjects[tpl.key] ?? ""}
            enabled={enabled[tpl.key] !== false}
            customHtml={customHtml[tpl.key] ?? ""}
            expanded={!!expanded[tpl.key]}
            onToggleExpand={() => setExpanded((prev) => ({ ...prev, [tpl.key]: !prev[tpl.key] }))}
            onSubjectChange={(v) => setSubjects((prev) => ({ ...prev, [tpl.key]: v }))}
            onEnabledChange={(v) => setEnabled((prev) => ({ ...prev, [tpl.key]: v }))}
            onHtmlChange={(v) => setCustomHtml((prev) => ({ ...prev, [tpl.key]: v }))}
            onSendTest={() => sendTest(tpl.key)}
            testing={testingKey === tpl.key}
          />
        ))}

        <button type="submit" disabled={saving} className="btn-primary w-full justify-center disabled:opacity-60 sticky bottom-4 shadow-lg">
          {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
          Save All Templates
        </button>
      </form>
    </div>
  );
}
