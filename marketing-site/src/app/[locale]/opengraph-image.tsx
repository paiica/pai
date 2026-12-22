import { ImageResponse } from "next/og";

export const alt = "Professional Artificial Intelligence Institute";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "80px",
          backgroundColor: "#171527",
          backgroundImage: "linear-gradient(135deg, #171527 0%, #2d2b43 100%)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            marginBottom: 36,
          }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 14,
              backgroundColor: "#14b8a6",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 28,
              fontWeight: 800,
              color: "#171527",
            }}
          >
            P
          </div>
          <div style={{ fontSize: 30, fontWeight: 700, color: "#f5f0eb", letterSpacing: -0.5 }}>
            PAII
          </div>
        </div>
        <div
          style={{
            fontSize: 58,
            fontWeight: 800,
            color: "#ffffff",
            lineHeight: 1.15,
            maxWidth: 950,
          }}
        >
          Globally Recognized AI Certifications
        </div>
        <div
          style={{
            fontSize: 28,
            color: "#c8c6de",
            marginTop: 24,
            maxWidth: 850,
          }}
        >
          Rigorous, credential-focused programs for professionals, managers, and executives ready to lead in the AI era.
        </div>
      </div>
    ),
    { ...size }
  );
}
