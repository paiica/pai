// Same convention as user-report-pdf.ts — @react-pdf/renderer, plain
// React.createElement (no JSX, no tsconfig change needed), the same brand
// palette. The QR code is NOT generated with a new library — same as every
// other QR code in this codebase, it's the qrserver.com image API fetched
// directly as an <Image>, pointing at the public verification URL.
import * as React from "react";
import { Document, Page, Text, View, Image, StyleSheet, renderToBuffer } from "@react-pdf/renderer";

const e = React.createElement;

const TEAL = "#0d9488";
const TEAL_LIGHT = "#ccfbf1";
const INK = "#171527";
const INK_MUTED = "#55516f";
const SAND = "#ece8e2";
const SAND_BORDER = "#ddd8d0";

const styles = StyleSheet.create({
  page: { backgroundColor: INK, color: "#fff", padding: 0, fontFamily: "Helvetica" },
  inner: { flex: 1, justifyContent: "center", alignItems: "center", padding: 60 },
  wordmark: { fontSize: 30, fontFamily: "Helvetica-Bold", color: "#fff", letterSpacing: 2, marginBottom: 4 },
  wordmarkSub: { fontSize: 9, color: TEAL_LIGHT, letterSpacing: 3, textTransform: "uppercase", marginBottom: 46 },
  credentialLabel: { fontSize: 10, color: "rgba(255,255,255,0.55)", textTransform: "uppercase", letterSpacing: 2, marginBottom: 10 },
  memberName: { fontSize: 24, fontFamily: "Helvetica-Bold", color: "#fff", marginBottom: 8, textAlign: "center" },
  tier: { fontSize: 13, color: TEAL_LIGHT, marginBottom: 36, textAlign: "center" },
  metaBox: { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", borderRadius: 8, padding: 20, width: 360, marginBottom: 30 },
  metaRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 8 },
  metaLabel: { fontSize: 8, color: "rgba(255,255,255,0.45)", textTransform: "uppercase", letterSpacing: 1 },
  metaValue: { fontSize: 9.5, color: "#fff", fontFamily: "Helvetica-Bold" },
  statusBadge: { fontSize: 8, fontFamily: "Helvetica-Bold", color: INK, backgroundColor: TEAL_LIGHT, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, textTransform: "uppercase" },
  qr: { width: 90, height: 90, marginBottom: 10 },
  verifyText: { fontSize: 7.5, color: "rgba(255,255,255,0.5)", textAlign: "center" },
  verifyUrl: { fontSize: 8, color: TEAL_LIGHT, textAlign: "center", marginTop: 2 },
});

export type MembershipCredentialData = {
  memberName: string;
  membershipNumber: string;
  planName: string;
  status: string;
  issueDate: string | null;
  expiryDate: string | null;
  verificationUrl: string;
};

function metaRow(label: string, value: string) {
  return e(View, { style: styles.metaRow }, e(Text, { style: styles.metaLabel }, label), e(Text, { style: styles.metaValue }, value));
}

export function buildMembershipCredentialDocument(data: MembershipCredentialData): React.ReactElement {
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(data.verificationUrl)}`;

  return e(
    Document,
    null,
    e(
      Page,
      { size: "A5", orientation: "landscape", style: styles.page },
      e(
        View,
        { style: styles.inner },
        e(Text, { style: styles.wordmark }, "PAII"),
        e(Text, { style: styles.wordmarkSub }, "Professional Artificial Intelligence Institute"),
        e(Text, { style: styles.credentialLabel }, "Digital Membership Credential"),
        e(Text, { style: styles.memberName }, data.memberName),
        e(Text, { style: styles.tier }, data.planName),
        e(
          View,
          { style: styles.metaBox },
          metaRow("Membership ID", data.membershipNumber),
          metaRow("Issue Date", data.issueDate ?? "—"),
          metaRow("Expiration Date", data.expiryDate ?? "No expiration"),
          e(View, { style: styles.metaRow }, e(Text, { style: styles.metaLabel }, "Status"), e(Text, { style: styles.statusBadge }, data.status.toUpperCase())),
        ),
        e(Image, { src: qrUrl, style: styles.qr }),
        e(Text, { style: styles.verifyText }, "Scan to verify, or visit:"),
        e(Text, { style: styles.verifyUrl }, data.verificationUrl),
      ),
    ),
  );
}

export async function renderMembershipCredentialPdf(data: MembershipCredentialData): Promise<Buffer> {
  return renderToBuffer(buildMembershipCredentialDocument(data) as any);
}
