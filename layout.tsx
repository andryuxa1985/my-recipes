import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "My Recipes",
  description: "A simple personal recipe library",
  manifest: "/manifest.json"
};
export default function RootLayout({children}:{children:React.ReactNode}) {
  return <html lang="en"><body>{children}</body></html>;
}