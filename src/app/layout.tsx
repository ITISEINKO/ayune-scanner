import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";
import ReactQueryProvider from "@/providers/ReactQueryProviders";
import { ThemeProvider } from "next-themes";

const jakartaSans = Plus_Jakarta_Sans({
	subsets: ["latin"],
	variable: "--font-plus-jakarta-sans",
});

export const metadata: Metadata = {
	title: "Production Scanner",
	description: "Open production tasks in ClickUp by barcode.",
	manifest: "/manifest.webmanifest",
	icons: {
		icon: [
			{ url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
			{ url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
			{ url: "/favicon.ico", sizes: "any" },
		],
		apple: "/apple-touch-icon.png",
	},
};

export const viewport: Viewport = {
	width: "device-width",
	initialScale: 1,
	themeColor: "#f7f6f2",
};

export default async function RootLayout({
	children,
}: Readonly<{ children: React.ReactNode }>) {
	return (
		<html lang="en" suppressHydrationWarning className={cn("font-sans", jakartaSans.variable)}>
			<body>
				<ThemeProvider attribute="class" defaultTheme="light" forcedTheme="light" enableSystem={false}>
					<ReactQueryProvider>{children}</ReactQueryProvider>
					<Toaster position="top-center" />
				</ThemeProvider>
			</body>
		</html>
	);
}
