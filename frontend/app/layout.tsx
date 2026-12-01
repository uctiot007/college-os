import type { Metadata } from "next";
import { DotGothic16, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import "./globals.css";

const dotGothic = DotGothic16({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-dot",
});

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-sans",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "college-os — Nothing × Limusic Academic Workspace",
  description:
    "Unified academic command center integrating Google Classroom, Gmail, Calendar, Hobbies, Reminders, and Focus Music.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${dotGothic.variable} ${spaceGrotesk.variable} ${jetbrainsMono.variable} dark h-full antialiased`}
    >
      <body className="min-h-full bg-[#09090B] text-white font-sans selection:bg-[#D71921] selection:text-white">
        {children}
      </body>
    </html>
  );
}
