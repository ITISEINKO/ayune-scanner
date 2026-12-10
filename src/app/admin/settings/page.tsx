"use client";

import { PageHeader } from "@/components/pageHeader";
import Link from "next/link";
import { useTheme } from "next-themes";
import {
	Box,
	ChevronRight,
	Info,
	Moon,
	ShieldCheck,
	Users,
} from "lucide-react";

export default function Settings() {
	const { resolvedTheme, setTheme } = useTheme();
	const groups = [
		{
			title: "Kelola",
			items: [
				{
					title: "Model LBY",
					description: "Import link, preview, dan aktifkan model",
					icon: Box,
					href: "/admin/import-3d",
				},
				{
					title: "Pengguna & aktivitas",
					description: "Aktivitas scan, peran, akses halaman",
					icon: Users,
					href: "/admin/users",
				},
				{
					title: "Akses administrator",
					description: "Siapa saja yang jadi admin",
					icon: ShieldCheck,
					href: "/admin/users",
				},
			],
		},
		{
			title: "Preferensi",
			items: [
				{
					title: "Tampilan",
					description: "Ganti mode terang / gelap",
					icon: Moon,
					href: undefined,
				},
				{
					title: "Info akses ClickUp",
					description: "Cara panel dicocokkan",
					icon: Info,
					href: undefined,
				},
			],
		},
	];

	return (
		<main className="mx-auto min-h-dvh max-w-120 bg-background pb-[calc(100px+env(safe-area-inset-bottom,0px))] lg:max-w-6xl">
			<PageHeader eyebrow="Admin" title="Pengaturan" />
			<div className="px-4 pt-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4">
				{groups.map((group) => (
					<section
						key={group.title}
						className="mb-4.5"
						aria-label={group.title}
					>
						<h2 className="mb-2 px-1 text-xs font-semibold text-muted-foreground">
							{group.title}
						</h2>
						<div className="divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/60 bg-card">
							{group.items.map(({ title, description, icon: Icon, href }) => {
								const content = (
									<>
										<span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted">
											<Icon size={18} strokeWidth={1.8} aria-hidden="true" />
										</span>
										<span className="min-w-0 flex-1">
											<span className="block text-sm font-semibold">
												{title}
											</span>
											<span className="block truncate text-xs text-muted-foreground">
												{description}
											</span>
										</span>
										{href ? (
											<ChevronRight
												size={16}
												aria-hidden="true"
												className="shrink-0 text-muted-foreground"
											/>
										) : title === "Tampilan" ? (
											<button
												type="button"
												role="switch"
												aria-label="Tema gelap"
												aria-checked={resolvedTheme === "dark"}
												disabled={!resolvedTheme}
												onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
												className="flex h-11 w-14 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
											>
												<span className={`flex h-6 w-11 items-center rounded-full p-0.5 transition-colors ${resolvedTheme === "dark" ? "bg-primary" : "bg-muted-foreground"}`}>
													<span className={`size-5 rounded-full bg-background shadow-sm transition-transform ${resolvedTheme === "dark" ? "translate-x-5" : ""}`} />
												</span>
											</button>
										) : (
											<span className="text-xs text-muted-foreground">
												Segera hadir
											</span>
										)}
									</>
								);
								return href ? (
									<Link
										key={title}
										href={href}
										className="flex min-h-17 items-center gap-3 px-3.5 py-3 hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary"
									>
										{content}
									</Link>
								) : (
									<div
										key={title}
										className="flex min-h-17 items-center gap-3 px-3.5 py-3"
									>
										{content}
									</div>
								);
							})}
						</div>
					</section>
				))}
			</div>
		</main>
	);
}
