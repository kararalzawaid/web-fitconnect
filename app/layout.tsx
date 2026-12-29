import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Assessments | FitConnect",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <div className="frame header-content">
            <span className="wordmark">FitConnect</span>
            <nav aria-label="Main">
              <Link href="/assessments" aria-current="page">
                Assessments
              </Link>
            </nav>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
