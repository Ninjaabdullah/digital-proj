import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "ECU Smart Lab Safety System",
  description: "Dashboard for ECU Smart Lab Safety System (SET-111 Project)",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-white text-black scrollbar-none">
        {children}
      </body>
    </html>
  );
}
