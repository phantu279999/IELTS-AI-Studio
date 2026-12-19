import type { Metadata } from "next";

import "./globals.css";
import { AppShell } from "@/components/AppShell";
import { AuthProvider } from "@/contexts/AuthContext";

export const metadata: Metadata = {
  title: "IELTS AI Studio — Exam & Resource Library",
  description:
    "Modern Academic Minimalist IELTS & English Exam Library with Reading, Listening, Writing, Speaking mock tests, 3-level AI feedback, and SM-2 vocabulary flashcards.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi">
      <body className="min-h-screen bg-[#F8FAFC] font-sans text-slate-900 antialiased">
        <AuthProvider>
          <AppShell>{children}</AppShell>
        </AuthProvider>
      </body>
    </html>
  );
}
