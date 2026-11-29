import type { Metadata } from "next";
import "@fontsource-variable/inter/wght.css";
import "@fontsource/barlow-condensed/latin-600.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "./globals.css";
export const metadata: Metadata = {
  title: "Chess Star · IIT Roorkee Winter Championship",
  description:
    "Verify your college email, find your pairing and play every move on your IIT Roorkee championship board.",
  icons: { icon: "/favicon.svg" },
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
