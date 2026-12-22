"use client";

import { useRouter } from "next/navigation";
import { ArrowRight, LoaderCircle, RefreshCw, Search } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/pageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useSelectProject } from "@/hooks/use-project-selection";
import { useProjects } from "@/hooks/use-projects";

export const ChooseProjectPage = ({
	selectable = true,
}: {
	selectable?: boolean;
}) => {
	const router = useRouter();
	const [search, setSearch] = useState("");
	const selectProject = useSelectProject();
	const {
		data: projects = [],
		isLoading: loading,
		isFetching,
		isError: error,
		sync,
	} = useProjects();
	const visibleProjects = projects.filter((project) =>
		`${project.custom_id ?? ""} ${project.name ?? ""}`
			.toLowerCase()
			.includes(search.trim().toLowerCase()),
	);
	// The transition keeps the card busy until the next page is on screen, not just until the request returns.
	const [navigating, startNavigation] = useTransition();
	const openingId =
		selectProject.isPending || navigating ? selectProject.variables : undefined;
	const chooseProject = (taskId: string) => {
		if (openingId) return;
		selectProject.mutate(taskId, {
			onSuccess: ({ path }) => startNavigation(() => router.push(path)),
			onError: () => toast.error("Project tidak dapat dipilih. Coba lagi."),
		});
	};
	const syncProjects = () =>
		void sync().catch(() =>
			toast.error("Project tidak dapat diperbarui. Coba lagi."),
		);

	return (
		<main className="mx-auto min-h-dvh max-w-lg bg-background pb-24">
			<PageHeader
				eyebrow="Daftar pekerjaan"
				title="Pilih project"
				action={
					<Button
						variant="secondary"
						size="sm"
						onClick={syncProjects}
						disabled={isFetching}
					>
						<RefreshCw className={isFetching ? "animate-spin" : ""} />
						Sync
					</Button>
				}
			>
				<div className="relative z-10 mt-4">
					<Search
						aria-hidden="true"
						className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
					/>
					<Input
						type="search"
						aria-label="Cari project"
						placeholder="Cari kode / nama project"
						className="min-h-10 rounded-xl border-border bg-card pl-9 text-base shadow-sm"
						value={search}
						onChange={(event) => setSearch(event.target.value)}
					/>
				</div>
			</PageHeader>

			<div className="space-y-5 px-4 pt-5">
				<section aria-labelledby="ongoing-projects">
					<div className="mb-4 flex items-center justify-between">
						<h2
							id="ongoing-projects"
							className="flex items-center gap-2 text-[11px] font-bold tracking-[0.18em] text-muted-foreground uppercase"
						>
							<span
								aria-hidden="true"
								className="size-1.5 rounded-full bg-primary/40"
							/>
							Ongoing
						</h2>
						<Badge
							variant="muted"
							className="h-5 rounded-full px-2 text-[10px]"
						>
							{visibleProjects.length} project
						</Badge>
					</div>
					<div className="space-y-3">
						{visibleProjects.map((project) => (
							<article
								key={project.id}
								className={`rounded-[1.35rem] border border-broder/40 bg-card text-card-foreground transition-opacity focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30 active:opacity-70 ${openingId && openingId !== project.id ? "pointer-events-none opacity-50" : ""}`}
								role={selectable ? "button" : undefined}
								aria-busy={openingId === project.id || undefined}
								aria-disabled={Boolean(openingId) || undefined}
								tabIndex={selectable ? 0 : undefined}
								onClick={
									selectable ? () => chooseProject(project.id) : undefined
								}
								onKeyDown={
									selectable
										? (event) => {
												if (event.key === "Enter" || event.key === " ") {
													event.preventDefault();
													chooseProject(project.id);
												}
											}
										: undefined
								}
							>
								<div className={selectable ? "cursor-pointer p-4" : "p-4"}>
									<div className="flex items-center justify-between gap-3">
										<Badge className="h-6 rounded-md bg-primary px-2 text-[11px] font-bold text-primary-foreground">
											{project.custom_id ?? project.id}
										</Badge>
									</div>
									<h3 className="mt-3 text-[17px] font-extrabold leading-snug tracking-tight">
										{project.name ?? "Tanpa nama"}
									</h3>
									{selectable && (
										<div className="mt-7 flex items-center justify-between">
											<p className="text-sm font-bold" role={openingId === project.id ? "status" : undefined}>
												{openingId === project.id
													? "Membuka project…"
													: "Pilih project ini"}
											</p>
											<span
												aria-hidden="true"
												className="flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground"
											>
												{openingId === project.id ? (
													<LoaderCircle
														aria-hidden="true"
														className="motion-safe:animate-spin"
													/>
												) : (
													<ArrowRight aria-hidden="true" />
												)}
											</span>
										</div>
									)}
								</div>
							</article>
						))}
						{loading &&
							Array.from({ length: 3 }, (_, index) => (
								<article
									key={index}
									aria-hidden="true"
									className="rounded-[1.35rem] border border-border/40 bg-card/50 p-4"
								>
									<Skeleton className="h-6 w-20 rounded-md" />
									<Skeleton className="mt-3 h-10 w-4/5" />
									<div className="mt-7 flex items-center justify-between">
										<Skeleton className="h-5 w-36" />
										<Skeleton className="size-8 rounded-full" />
									</div>
								</article>
							))}
						{!loading && !error && !visibleProjects.length && (
							<p className="text-sm text-muted-foreground">
								Tidak ada project ongoing.
							</p>
						)}
						{error && (
							<p className="text-sm text-destructive">
								Project tidak dapat dimuat. Coba lagi.
							</p>
						)}
					</div>
				</section>
			</div>
		</main>
	);
};
