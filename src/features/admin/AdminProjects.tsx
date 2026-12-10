"use client";

import Link from "next/link";
import {
	ArrowRight,
	Check,
	FolderCheck,
	FolderClock,
	FolderOpen,
	Play,
	RefreshCw,
	Search,
	SearchX,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { PageHeader } from "@/components/pageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useProjects } from "@/hooks/use-projects";
import {
	Dialog,
	DialogContent,
	DialogTitle,
	DialogDescription,
	DialogFooter,
} from "@/components/ui/dialog";
import type { ClickUpTask } from "@/types/clickup";
import type { ProjectListStatus } from "@/types/project";

const projectStatuses = {
	"in progress": {
		label: "In progress",
		description: "Project yang sedang dikerjakan. ",
		emptyTitle: "Belum ada project berjalan",
		emptyDescription:
			"Project yang sudah dimulai akan muncul di sini. Pilih project di Todo untuk mulai bekerja.",
		emptyIcon: FolderOpen,
	},
	"to do": {
		label: "Todo",
		description: "Project yang belum dimulai. ",
		emptyTitle: "Belum ada project Todo",
		emptyDescription:
			"Belum ada project yang menunggu dimulai. Gunakan Sync untuk memeriksa daftar terbaru.",
		emptyIcon: FolderClock,
	},
	complete: {
		label: "Selesai",
		description: "Project yang sudah selesai.",
		emptyTitle: "Belum ada project selesai",
		emptyDescription:
			"Project yang ditandai selesai akan muncul di sini, lengkap dengan ringkasan dan riwayatnya.",
		emptyIcon: FolderCheck,
	},
};

export const AdminProjects = () => {
	const [search, setSearch] = useState("");
	const [status, setStatus] = useState<ProjectListStatus>("in progress");
	useEffect(() => {
		const savedStatus = window.localStorage.getItem("admin-projects-status");
		if (
			savedStatus === "to do" ||
			savedStatus === "in progress" ||
			savedStatus === "complete"
		)
			setStatus(savedStatus);
	}, []);
	const [selectedProject, setSelectedProject] = useState<ClickUpTask | null>(
		null,
	);
	const [starting, setStarting] = useState(false);
	const [startError, setStartError] = useState("");
	const queryClient = useQueryClient();
	const {
		data: projects = [],
		isLoading: loading,
		isFetching,
		isError: error,
		sync,
	} = useProjects(status);
	const visibleProjects = projects.filter((project) =>
		`${project.custom_id ?? ""} ${project.name ?? ""}`
			.toLowerCase()
			.includes(search.trim().toLowerCase()),
	);
	const EmptyIcon = search.trim() ? SearchX : projectStatuses[status].emptyIcon;
	const selectStatus = (value: ProjectListStatus) => {
		window.localStorage.setItem("admin-projects-status", value);
		setStatus(value);
	};
	const syncProjects = () =>
		void sync().catch(() =>
			toast.error("Project tidak dapat diperbarui. Coba lagi."),
		);
	const confirmStart = async () => {
		if (!selectedProject || starting) return;
		setStarting(true);
		setStartError("");
		try {
			const response = await fetch("/api/projects", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ task_id: selectedProject.id }),
			});
			if (!response.ok || response.redirected) throw new Error("start");
			const { task } = (await response.json()) as { task: ClickUpTask };
			await queryClient.cancelQueries({ queryKey: ["projects"] });
			queryClient.setQueryData<ClickUpTask[]>(["projects", "to do"], (tasks) =>
				tasks?.filter((project) => project.id !== task.id),
			);
			queryClient.setQueryData<ClickUpTask[]>(["projects"], (tasks = []) => [
				...tasks.filter((project) => project.id !== task.id),
				task,
			]);
			setSelectedProject(null);
			setStatus("in progress");
			toast.success("Project berhasil dimulai.");
		} catch {
			setStartError(
				"Project belum dapat dikonfirmasi. Coba lagi atau gunakan Sync untuk memeriksa status ClickUp.",
			);
		} finally {
			setStarting(false);
		}
	};

	return (
		<main className="mx-auto min-h-dvh max-w-lg bg-background pb-24 lg:max-w-6xl">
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

			<section className="space-y-4 px-4 pt-5" aria-label="Daftar project">
				<div
					className="flex flex-wrap gap-2"
					role="group"
					aria-label="Status project"
				>
					{(["to do", "in progress", "complete"] as const).map((value) => (
						<Button
							key={value}
							type="button"
							variant={status === value ? "secondary" : "outline"}
							className="min-h-11 rounded-full"
							aria-pressed={status === value}
							onClick={() => selectStatus(value)}
						>
							{projectStatuses[value].label}
						</Button>
					))}
				</div>
				<div>
					<p className="mb-4 text-sm text-muted-foreground">
						{projectStatuses[status].description}
					</p>
					<div className="mb-4 flex items-center justify-between">
						<h2
							id="filtered-projects"
							className="flex items-center gap-2 text-[11px] font-bold tracking-[0.18em] text-muted-foreground uppercase"
						>
							<span
								aria-hidden="true"
								className="size-1.5 rounded-full bg-primary/40"
							/>
							{projectStatuses[status].label}
						</h2>
						<Badge
							variant="muted"
							className="h-5 rounded-full px-2 text-[10px]"
						>
							{visibleProjects.length} project
						</Badge>
					</div>
					<div className="space-y-3 lg:grid lg:grid-cols-2 lg:gap-4 lg:space-y-0 xl:grid-cols-3">
						{visibleProjects.map((project) => {
							if (status === "to do")
								return (
									<article
										key={project.id}
										className="min-w-0 rounded-[1.35rem] border border-border/40 bg-card p-4 text-card-foreground"
									>
										<div className="min-w-0">
											<Badge className="h-auto min-h-6 max-w-full rounded-md bg-primary px-2 py-1 text-[11px] font-bold whitespace-normal text-primary-foreground">
												<span className="wrap-anywhere">
													{project.custom_id ?? project.id}
												</span>
											</Badge>
											<h3 className="mt-3 text-[17px] leading-snug font-extrabold tracking-tight wrap-anywhere">
												{project.name ?? "Tanpa nama"}
											</h3>
											<p className="mt-1 text-sm text-muted-foreground">
												Belum dimulai
											</p>
										</div>
										<Button
											className="mt-4 min-h-14 w-full gap-2 rounded-2xl bg-accent text-base text-white hover:bg-accent/80"
											aria-label={`Mulai project ${project.name ?? project.custom_id ?? project.id}`}
											onClick={() => {
												setStartError("");
												setSelectedProject(project);
											}}
										>
											<Play aria-hidden="true" />
											Mulai project
										</Button>
									</article>
								);
							const className =
								"block min-w-0 w-full text-left rounded-[1.35rem] border border-border/40 bg-card text-card-foreground transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30";
							const content = (
								<div className="p-4">
									<div className="flex items-center justify-between gap-3">
										<Badge className="h-6 rounded-md bg-primary px-2 text-[11px] font-bold text-primary-foreground">
											{project.custom_id ?? project.id}
										</Badge>
									</div>
									<h3 className="mt-3 text-[17px] font-extrabold leading-snug tracking-tight wrap-anywhere">
										{project.name ?? "Tanpa nama"}
									</h3>
									<div className="mt-7 flex items-center justify-between">
										<p className="text-sm font-bold">Lihat detail project</p>
										<span
											aria-hidden="true"
											className="flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground"
										>
											<ArrowRight aria-hidden="true" />
										</span>
									</div>
								</div>
							);
							return (
								<Link
									key={project.id}
									href={`/admin/project?task_id=${encodeURIComponent(project.id)}${status === "complete" ? "&review=completed" : ""}`}
									className={className}
								>
									{content}
								</Link>
							);
						})}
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
							<div
								role="status"
								className="rounded-3xl border border-border/60 bg-card/60 px-5 pt-5 pb-7 text-center lg:col-span-full"
							>
								<div
									aria-hidden="true"
									className="relative mx-auto mb-2 w-52 max-w-full"
								>
									<img
										src="/empty-projects.svg"
										alt=""
										width={240}
										height={180}
										className="h-auto w-full"
									/>
								</div>
								<h3 className="text-lg leading-snug font-extrabold tracking-tight">
									{search.trim()
										? "Project tidak ditemukan"
										: projectStatuses[status].emptyTitle}
								</h3>
								<p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed wrap-anywhere text-muted-foreground">
									{search.trim()
										? `Tidak ada project ${projectStatuses[status].label.toLowerCase()} yang cocok dengan “${search.trim()}”. Coba kode atau nama lain.`
										: projectStatuses[status].emptyDescription}
								</p>
								{search.trim() ? (
									<Button
										variant="outline"
										className="mt-5 rounded-xl bg-card"
										onClick={() => setSearch("")}
									>
										<SearchX aria-hidden="true" /> Hapus pencarian
									</Button>
								) : (
									<Button
										variant="outline"
										className="mt-5 rounded-xl bg-card"
										onClick={() =>
											selectStatus(
												status === "in progress" ? "to do" : "in progress",
											)
										}
									>
										{status === "in progress"
											? "Lihat project Todo"
											: "Lihat project berjalan"}
										<ArrowRight aria-hidden="true" />
									</Button>
								)}
							</div>
						)}
						{error && (
							<p className="text-sm text-destructive lg:col-span-full">
								Project tidak dapat dimuat. Coba lagi.
							</p>
						)}
					</div>
				</div>
			</section>
			<Dialog
				open={!!selectedProject}
				onOpenChange={(open) => {
					if (!open && !starting) setSelectedProject(null);
				}}
			>
				<DialogContent
					showCloseButton={!starting}
					className="top-auto bottom-0 max-h-dvh max-w-lg translate-y-0 gap-4 overflow-y-auto rounded-b-none bg-background p-4 pt-7 sm:top-1/2 sm:bottom-auto sm:max-w-md sm:-translate-y-1/2 sm:rounded-b-3xl"
				>
					<span
						aria-hidden="true"
						className="absolute top-2 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full bg-border sm:hidden"
					/>
					<DialogTitle className="pr-10 text-xl leading-snug font-extrabold wrap-anywhere">
						Mulai{" "}
						{selectedProject?.name ??
							selectedProject?.custom_id ??
							selectedProject?.id}
						?
					</DialogTitle>
					<DialogDescription className="space-y-2 text-foreground">
						<span className="flex items-start gap-3 rounded-2xl bg-card p-3">
							<Check
								aria-hidden="true"
								className="mt-0.5 size-4 shrink-0 text-emerald-600"
							/>
							<span>
								Status project di ClickUp berubah jadi{" "}
								<strong>In Progress.</strong>
							</span>
						</span>
						<span className="flex items-start gap-3 rounded-2xl bg-card p-3">
							<Check
								aria-hidden="true"
								className="mt-0.5 size-4 shrink-0 text-emerald-600"
							/>
							<span>
								Petugas langsung bisa memilih project ini dan mulai scan.
							</span>
						</span>
					</DialogDescription>
					{startError && (
						<p role="alert" className="text-sm text-destructive">
							{startError}
						</p>
					)}
					<DialogFooter className="-mx-4 -mb-4 grid grid-cols-2 border-t border-border px-4 py-3 sm:grid">
						<Button
							variant="outline"
							className="rounded-2xl bg-card"
							disabled={starting}
							onClick={() => setSelectedProject(null)}
						>
							Nanti dulu
						</Button>
						<Button
							className="rounded-2xl bg-accent text-accent-foreground hover:bg-accent/80"
							disabled={starting}
							onClick={() => void confirmStart()}
						>
							{starting ? "Memulai..." : "Ya, mulai"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</main>
	);
};
