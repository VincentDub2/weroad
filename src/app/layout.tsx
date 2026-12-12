import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "WeRoad | Trip search",
  description: "A prototype for conversational trip search on WeRoad.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
