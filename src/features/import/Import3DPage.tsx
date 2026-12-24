"use client";
import { PageHeader } from "@/components/pageHeader";

import {
	useEffect,
	useRef,
	useState,
	type CSSProperties,
	type FormEvent,
} from "react";
import Link from "next/link";
import {
	Check,
	Circle,
	CircleAlert,
	EllipsisVertical,
	Info,
	LoaderCircle,
	RotateCcw,
	Search,
	Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PanelViewerDetailPage } from "@/features/panel-viewer/PanelViewerDetailPage";
import {
	TRIAL_MODEL_PAGE_SIZE,
	type TrialPublicModel,
} from "@/types/publicModel";
import {
	STATUS_BADGE_CLASS_NAME,
	STATUS_COLOR_CONFIG,
} from "@/lib/colorStatusConfig";

const activeStatusStyle = {
	"--status-color": STATUS_COLOR_CONFIG.TERPASANG_DIGUNAKAN.color,
	"--status-text-color": STATUS_COLOR_CONFIG.TERPASANG_DIGUNAKAN.textColor,
} as CSSProperties;
const previewStatusStyle = {
	"--status-color": STATUS_COLOR_CONFIG.SEDANG_DIPACKING.color,
	"--status-text-color": STATUS_COLOR_CONFIG.SEDANG_DIPACKING.textColor,
} as CSSProperties;

const importSteps = [
	{ stage: "downloading", label: "Mengunduh model" },
	{ stage: "panels", label: "Membaca panel" },
	{ stage: "rooms", label: "Menyusun ruang" },
	{ stage: "textures", label: "Mengunduh texture" },
	{ stage: "saving", label: "Menyimpan versi" },
] as const;

export function Import3DPage({
	workspace = "Admin",
}: {
	workspace?: "Admin" | "Drafter";
}) {
	const [url, setUrl] = useState("");
	const [search, setSearch] = useState("");
	const [models, setModels] = useState<TrialPublicModel[]>([]);
	const [preview, setPreview] = useState<{
		model: TrialPublicModel;
		revision: string;
		rooms: { id: string; name: string }[];
	} | null>(null);
	const [checked, setChecked] = useState(false);
	const [ready, setReady] = useState(false);
	const [loading, setLoading] = useState(true);
	const [busy, setBusy] = useState(false);
	const [hplRefreshing, setHplRefreshing] = useState("");
	const [previewButton, setPreviewButton] = useState("");
	const [message, setMessage] = useState("");
	const [importStage, setImportStage] = useState<
		(typeof importSteps)[number]["stage"] | null
	>(null);
	const [importError, setImportError] = useState("");
	const [deactivating, setDeactivating] = useState<TrialPublicModel | null>(
		null,
	);
	const [hplSyncedAt, setHplSyncedAt] = useState<Record<string, string | null>>(
		{},
	);
	const [total, setTotal] = useState(0);
	const [loadingMore, setLoadingMore] = useState(false);
	const loadRequest = useRef(0);
	const importController = useRef<AbortController | null>(null);
	const urlInput = useRef<HTMLInputElement>(null);
	useEffect(() => () => importController.current?.abort(), []);
	async function load(
		offset = 0,
		query = search,
		limit = TRIAL_MODEL_PAGE_SIZE,
	) {
		const request = ++loadRequest.current;
		const response = await fetch(
			`/api/admin/trial-3d-import?${new URLSearchParams({ offset: String(offset), limit: String(limit), search: query.trim() })}`,
			{ cache: "no-store" },
		);
		if (!response.ok) throw new Error("Daftar model tidak dapat dimuat.");
		const data = (await response.json()) as {
			models: TrialPublicModel[];
			total: number;
		};
		// A newer search or reload already replaced this request.
		if (request !== loadRequest.current) return data.models;
		setTotal(data.total);
		setModels((current) =>
			offset
				? [
						...current,
						...data.models.filter(
							(model) => !current.some((item) => item.id === model.id),
						),
					]
				: data.models,
		);
		return data.models;
	}
	// Keeps the models already loaded on screen after activate/deactivate.
	const reload = () =>
		load(0, search, Math.min(100, Math.max(models.length, TRIAL_MODEL_PAGE_SIZE)));
	useEffect(() => {
		const timer = setTimeout(
			() =>
				load(0, search)
					.catch((error) => setMessage(error.message))
					.finally(() => setLoading(false)),
			search ? 300 : 0,
		);
		return () => clearTimeout(timer);
	}, [search]);
	async function submit(event: FormEvent) {
		event.preventDefault();
		if (busy) return;
		setBusy(true);
		setMessage("");
		setImportError("");
		const controller = new AbortController();
		const timeout = AbortSignal.timeout(290000);
		let lastStep: (typeof importSteps)[number] | undefined;
		importController.current = controller;
		setImportStage("downloading");
		try {
			const response = await fetch("/api/admin/trial-3d-import", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Accept: "application/x-ndjson",
				},
				body: JSON.stringify({ url }),
				signal: AbortSignal.any([controller.signal, timeout]),
			});
			let result:
				| {
						ok?: boolean;
						error?: string;
						id?: string;
						name?: string;
						revision?: string;
						created?: boolean;
				  }
				| undefined;
			const contentType = response.headers.get("content-type");
			if (response.body && contentType?.includes("application/x-ndjson")) {
				const reader = response.body
					.pipeThrough(new TextDecoderStream())
					.getReader();
				let buffer = "";
				try {
					while (true) {
						const { value, done } = await reader.read();
						buffer += value ?? "";
						const lines = buffer.split("\n");
						buffer = lines.pop() ?? "";
						if (done && buffer.trim()) lines.push(buffer);
						for (const line of lines.filter((item) => item.trim())) {
							const item = JSON.parse(line);
							const step = importSteps.find(
								(entry) => entry.stage === item.stage,
							);
							if (step) {
								lastStep = step;
								setImportStage(step.stage);
							} else result = item;
						}
						if (done) break;
					}
				} finally {
					reader.releaseLock();
				}
			} else if (contentType?.includes("application/json")) {
				result = await response.json();
			}
			if (typeof result?.error === "string" && result.error.trim()) {
				setImportError(result.error);
				return;
			}
			if (!response.ok || !result?.ok)
				throw new Error("Missing import result");
			setUrl("");
			try {
				// The list is paged, so search for the imported model to show it.
				const name = result.name ?? search;
				setSearch(name);
				const updated = await load(0, name);
				const model = updated.find((item) => item.id === result.id);
				const version = model?.versions.find(
					(item) => item.revision === result.revision,
				);
				setMessage(
					`${result.created ? "Versi baru disimpan" : "Tidak ada perubahan: cocok dengan versi tersimpan"}${version ? ` V${version.number}` : ""}${model?.activeRevision === result.revision ? " (aktif)" : ""}. Periksa preview sebelum aktivasi.`,
				);
			} catch {
				setMessage(
					"Model berhasil diimport, tetapi daftar gagal dimuat. Muat ulang halaman.",
				);
			}
		} catch {
			if (controller.signal.aborted) {
				setMessage("Import dibatalkan. Muat ulang halaman untuk memeriksa apakah versi baru tersimpan.");
				return;
			}
			const reason = timeout.aborted
				? "Import melewati batas waktu."
				: "Hasil import belum diterima.";
			const stepHint = lastStep ? ` Tahap terakhir: ${lastStep.label}.` : "";
			const retryHint = !lastStep || lastStep.stage === "saving"
				? "Muat ulang halaman untuk memeriksa daftar versi sebelum mencoba lagi."
				: "Periksa koneksi internet, lalu coba import kembali.";
			setImportError(
				`${reason}${stepHint} ${retryHint}`,
			);
		} finally {
			importController.current = null;
			setImportStage(null);
			setBusy(false);
		}
	}
	async function openPreview(
		model: TrialPublicModel,
		revision: string,
		button: string,
	) {
		setBusy(true);
		setPreviewButton(button);
		setMessage("");
		try {
			const response = await fetch(
				`/api/admin/trial-3d-import?${new URLSearchParams({ id: model.id, revision })}`,
			);
			if (!response.ok) throw new Error("Preview tidak dapat dimuat.");
			const data = await response.json();
			setChecked(false);
			setReady(false);
			setPreview({ model, revision, rooms: data.rooms });
		} catch (error) {
			setMessage(error instanceof Error ? error.message : "Preview gagal.");
		} finally {
			setPreviewButton("");
			setBusy(false);
		}
	}
	async function activate() {
		if (!preview || !checked || !ready || busy) return;
		setBusy(true);
		setMessage("");
		try {
			const response = await fetch("/api/admin/trial-3d-import", {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					id: preview.model.id,
					revision: preview.revision,
					expected: preview.model.activeRevision,
				}),
			});
			const result = await response.json();
			if (!response.ok) throw new Error(result.error);
			setPreview(null);
			toast.success("Versi model berhasil diaktifkan.");
			await reload().catch(() =>
				setMessage(
					"Versi berhasil diaktifkan, tetapi daftar gagal dimuat. Muat ulang halaman.",
				),
			);
		} catch (error) {
			setMessage(error instanceof Error ? error.message : "Aktivasi gagal.");
			setPreview(null);
		} finally {
			setBusy(false);
		}
	}
	async function refreshHpl(model: TrialPublicModel) {
		if (!model.activeRevision || busy) return;
		setBusy(true);
		setHplRefreshing(model.id);
		setMessage("");
		try {
			const response = await fetch(
				`/api/panel/hpl?${new URLSearchParams({ id: model.id, revision: model.activeRevision })}`,
				{ method: "POST" },
			);
			if (!response.ok)
				throw new Error("Kode HPL gagal diperbarui. Coba lagi.");
			const data = (await response.json()) as {
				panels: { syncedAt?: string }[];
			};
			const syncedAt = data.panels.reduce<string | null>(
				(latest, panel) =>
					panel.syncedAt && (!latest || panel.syncedAt > latest)
						? panel.syncedAt
						: latest,
				null,
			);
			setHplSyncedAt((previous) => ({
				...previous,
				[`${model.id}:${model.activeRevision}`]: syncedAt,
			}));
			toast.success("Kode HPL model aktif berhasil diperbarui.");
		} catch (error) {
			setMessage(
				error instanceof Error ? error.message : "Kode HPL gagal diperbarui.",
			);
		} finally {
			setHplRefreshing("");
			setBusy(false);
		}
	}
	async function loadHplSyncTime(model: TrialPublicModel) {
		if (!model.activeRevision) return;
		const key = `${model.id}:${model.activeRevision}`;
		try {
			const response = await fetch(
				`/api/panel/hpl?${new URLSearchParams({ id: model.id, revision: model.activeRevision })}`,
			);
			if (!response.ok) throw new Error("HPL unavailable");
			const data = (await response.json()) as { syncedAt: string | null };
			setHplSyncedAt((previous) => ({
				...previous,
				[key]:
					previous[key] &&
					previous[key] !== "error" &&
					(!data.syncedAt || previous[key]! > data.syncedAt)
						? previous[key]
						: data.syncedAt,
			}));
		} catch {
			setHplSyncedAt((previous) =>
				key in previous ? previous : { ...previous, [key]: "error" },
			);
		}
	}
	async function deactivate(model: TrialPublicModel) {
		if (!model.activeRevision || busy) return;
		setBusy(true);
		setMessage("");
		try {
			const response = await fetch("/api/admin/trial-3d-import", {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					id: model.id,
					revision: null,
					expected: model.activeRevision,
				}),
			});
			const result = await response.json();
			if (!response.ok) throw new Error(result.error);
			setDeactivating(null);
			setMessage(
				"Model 3D dinonaktifkan. Data dan riwayat tetap tersimpan; gunakan viewer old bila diperlukan.",
			);
			await reload();
		} catch (error) {
			setMessage(
				error instanceof Error ? error.message : "Gagal menonaktifkan model.",
			);
		} finally {
			setBusy(false);
		}
	}
	return (
		<main className={`mx-auto min-h-dvh max-w-lg bg-background pb-28 ${workspace === "Admin" ? "lg:max-w-6xl" : ""}`}>
			<PageHeader
				eyebrow={workspace}
				title="Model LBY 3D Ver2"
				backHref={workspace === "Admin" ? "/admin/settings" : undefined}
				action={
					<DropdownMenu>
						<DropdownMenuTrigger
							aria-label="Menu model"
							className="flex size-11 items-center justify-center rounded-full hover:bg-background/50 focus-visible:outline-2 focus-visible:outline-ring"
						>
							<EllipsisVertical aria-hidden="true" className="size-5" />
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end">
							<DropdownMenuItem render={<Link href="/cari-lokasi" />}>
								Buka pencarian lokasi
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				}
			>
				<p className="relative mt-2 text-sm text-muted-foreground">
					Kelola model aktif untuk pencarian lokasi panel.
				</p>
			</PageHeader>
			<div className={`space-y-6 px-4 pt-5 ${workspace === "Admin" ? "lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0" : ""}`}>
				<div className={`space-y-6 ${workspace === "Admin" ? "xl:sticky xl:top-[calc(8rem+env(safe-area-inset-top,0px))] xl:max-h-[calc(100dvh-9rem-env(safe-area-inset-top,0px))] xl:overflow-y-auto" : ""}`}>
				{importStage ? (
					<section
						aria-label="Progres import"
						className="rounded-[1.35rem] border border-border/40 bg-card p-4 shadow-sm"
					>
						<h2 className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
							Sedang mengimport
						</h2>
						<ol className="my-5 space-y-4">
							{importSteps.map((step, index) => {
								const current = importSteps.findIndex(
									(item) => item.stage === importStage,
								);
								return (
									<li
										key={step.stage}
										aria-current={index === current ? "step" : undefined}
										className={`flex items-center gap-3 text-sm ${index === current ? "font-medium text-foreground" : "text-muted-foreground"}`}
									>
										{index < current ? (
											<Check
												aria-hidden="true"
												className="size-6 text-[#22c55e]"
											/>
										) : index === current ? (
											<LoaderCircle
												aria-hidden="true"
												className="size-6 motion-safe:animate-spin text-[#22c55e]"
											/>
										) : (
											<Circle
												aria-hidden="true"
												className="size-6 text-border"
											/>
										)}
										{step.label}
									</li>
								);
							})}
						</ol>
						<Progress
							aria-label="Progres tahapan import"
							value={importSteps.findIndex(
								(step) => step.stage === importStage,
							)}
							max={importSteps.length}
							className="gap-0 **:data-[slot=progress-track]:h-1.5 **:data-[slot=progress-indicator]:min-w-[15%] **:data-[slot=progress-indicator]:bg-[#22c55e]"
						/>
						<div className="mt-1 flex justify-end">
							<Button
								type="button"
								variant="ghost"
								size="sm"
								disabled={importStage === "saving"}
								onClick={() => importController.current?.abort()}
								className="h-8 px-1 text-xs font-semibold text-destructive"
							>
								Batalkan
							</Button>
						</div>
						<p role="status" className="sr-only">
							{importSteps.find((step) => step.stage === importStage)?.label}
						</p>
					</section>
				) : (
					<form
						onSubmit={submit}
						className="space-y-4 rounded-[1.35rem] border border-border/40 bg-card p-4 shadow-sm"
					>
						<h2 className="font-bold">Import model baru</h2>
						<div className="space-y-2">
							<label htmlFor="trial-lby-url" className="text-sm font-medium">
								Link share LBY
							</label>
							<Input
								id="trial-lby-url"
								ref={urlInput}
								type="url"
								required
								maxLength={20000}
								value={url}
								onChange={(event) => {
									setUrl(event.target.value);
									setImportError("");
								}}
								disabled={busy}
								placeholder="https://www.lbyerp.com/#/cadVisitor?..."
								className="h-11 rounded-xl bg-background"
							/>
						</div>
						<p className="text-xs text-muted-foreground">
							Model disimpan sebagai kandidat. Periksa preview sebelum aktivasi.
						</p>
						{importError && (
							<Alert variant="destructive">
								<CircleAlert aria-hidden="true" />
								<AlertTitle>Import gagal</AlertTitle>
								<AlertDescription>{importError}</AlertDescription>
							</Alert>
						)}
						<Button
							type="submit"
							disabled={busy || !url.trim()}
							className="w-full rounded-xl"
						>
							{busy ? <LoaderCircle className="animate-spin" /> : <Upload />}{" "}
							{busy ? "Mengimport model..." : "Import model"}
						</Button>
					</form>
				)}
				{message && (
					<Alert role="status" className="border border-border">
						<Info aria-hidden="true" />
						<AlertDescription className="text-foreground">
							{message}
						</AlertDescription>
					</Alert>
				)}
				</div>
				<section className="min-w-0 space-y-3" aria-busy={loading}>
					<div className={`space-y-3 ${workspace === "Admin" ? "xl:sticky xl:top-[calc(8rem+env(safe-area-inset-top,0px))] xl:z-10 xl:bg-background xl:py-3" : ""}`}>
					<div className="flex items-center justify-between">
						<h2 className="font-bold">Model tersimpan</h2>
						<span className="text-xs text-muted-foreground">
							{total} model
						</span>
					</div>
					<div className="relative">
						<Search
							aria-hidden="true"
							className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
						/>
						<Input
							type="search"
							aria-label="Cari model tersimpan"
							placeholder="Cari nama model..."
							value={search}
							onChange={(event) => setSearch(event.target.value)}
							className="h-11 rounded-xl pl-9"
						/>
					</div>
					</div>
					{loading ? (
						<p role="status" className="text-sm text-muted-foreground">
							Memuat model...
						</p>
					) : models.length ? (
						models.map((model) => {
							const latest = model.versions[0];
							if (!latest) return null;
							const candidate = latest.revision !== model.activeRevision;
							return (
								<article
									key={model.id}
									aria-label={model.name}
									style={candidate ? previewStatusStyle : activeStatusStyle}
									className={`overflow-hidden rounded-2xl border bg-card text-card-foreground ${candidate ? "border-[color-mix(in_srgb,var(--status-color)_40%,transparent)]" : "border-border/60"}`}
								>
									<details
										className="group/model"
										onToggle={(event) => {
											if (event.currentTarget.open) void loadHplSyncTime(model);
										}}
									>
										<summary className="flex cursor-pointer list-none items-center gap-3 p-4 transition-colors hover:bg-muted/40 group-open/model:bg-muted/30 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
											<span
												style={
													model.activeRevision
														? activeStatusStyle
														: previewStatusStyle
												}
												aria-label={
													model.activeRevision
														? "Sedang digunakan"
														: "Belum digunakan"
												}
												className="size-2 shrink-0 rounded-full bg-(--status-color) ring-4 ring-[color-mix(in_srgb,var(--status-color)_12%,transparent)]"
											/>
											<div className="min-w-0 flex-1">
												<h3
													className="truncate text-sm font-bold"
													title={model.name}
												>
													{model.name}
												</h3>
												<p className="mt-0.5 text-xs text-muted-foreground">
													V{latest.number} ·{" "}
													{new Date(latest.importedAt).toLocaleString("id-ID", {
														timeZone: "Asia/Jakarta",
														day: "2-digit",
														month: "2-digit",
														hour: "2-digit",
														minute: "2-digit",
													})}
												</p>
											</div>
											<Badge
												variant="outline"
												style={
													candidate ? previewStatusStyle : activeStatusStyle
												}
												className={
													STATUS_BADGE_CLASS_NAME +
													" rounded-full px-2 py-1 text-[10px] font-semibold"
												}
											>
												{candidate ? "Perlu preview" : "Aktif"}
											</Badge>
											<span
												aria-hidden="true"
												className="text-xs text-muted-foreground transition-transform group-open/model:rotate-180"
											>
												&#9662;
											</span>
										</summary>
										<div className="space-y-4 border-t border-border/50 p-4">
											{latest.panelCount != null && (
												<p className="text-xs text-muted-foreground">
													{latest.panelCount} panel terpetakan ·{" "}
													{latest.groupCount} grup
												</p>
											)}
											<div className="grid grid-cols-2 gap-2">
												<Button
													type="button"
													disabled={busy}
													className="h-11 rounded-xl shadow-sm"
													onClick={() =>
														void openPreview(
															model,
															latest.revision,
															`${model.id}:latest`,
														)
													}
												>
													{previewButton === `${model.id}:latest` && (
														<LoaderCircle
															aria-hidden="true"
															className="motion-safe:animate-spin"
														/>
													)}{" "}
													Preview 3D
												</Button>
												<Button
													type="button"
													variant="outline"
													disabled={busy}
													className="h-11 rounded-xl"
													onClick={() => {
														urlInput.current?.focus();
														urlInput.current?.scrollIntoView({
															block: "center",
															behavior: "smooth",
														});
													}}
												>
													Update model
												</Button>
											</div>
											<div className="rounded-xl bg-muted/50 px-3">
												<div className="flex items-center justify-between gap-3 py-3">
													<div>
														<p className="text-sm font-medium">
															Dipakai untuk pencarian
														</p>
														<p className="text-xs text-muted-foreground">
															{model.activeRevision
																? "Model 3D ini aktif"
																: "Model 3D belum aktif"}
														</p>
													</div>
													<Checkbox
														role="switch"
														aria-label={`Dipakai untuk pencarian: ${model.name}`}
														checked={Boolean(model.activeRevision)}
														disabled={busy}
														onCheckedChange={() =>
															model.activeRevision
																? (setMessage(""), setDeactivating(model))
																: void openPreview(
																		model,
																		latest.revision,
																		`${model.id}:latest`,
																	)
														}
														className="h-7 w-12 justify-start rounded-full border-input bg-muted p-1 before:size-5 before:rounded-full before:bg-card before:shadow-sm before:transition-transform data-checked:bg-green-500 data-checked:border-green-500 data-checked:before:translate-x-5 **:data-[slot=checkbox-indicator]:hidden"
													/>
												</div>
												{model.activeRevision && (
													<div className="border-t py-3">
														<div className="flex items-center justify-between gap-3">
															<div>
																<p className="text-sm font-medium">Kode HPL</p>
																<p className="text-xs text-muted-foreground">
																	{hplRefreshing === model.id
																		? "Memperbarui HPL…"
																		: hplSyncedAt[
																					`${model.id}:${model.activeRevision}`
																			  ] === "error"
																			? "Waktu sinkronisasi tidak tersedia"
																			: hplSyncedAt[
																						`${model.id}:${model.activeRevision}`
																				  ]
																				? `Terakhir sinkron: ${new Date(hplSyncedAt[`${model.id}:${model.activeRevision}`]!).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}`
																				: `${model.id}:${model.activeRevision}` in
																					  hplSyncedAt
																					? "Belum disinkronkan"
																					: "Memuat waktu sinkronisasi…"}
																</p>
															</div>
															<Button
																type="button"
																variant="outline"
																size="sm"
																className="bg-accent/30"
																disabled={busy}
																aria-label="Refresh HPL model aktif"
																onClick={() => void refreshHpl(model)}
															>
																<RotateCcw
																	aria-hidden="true"
																	className="size-4"
																/>
																Refresh
															</Button>
														</div>
														{hplRefreshing === model.id && (
															<Progress
																value={null}
																aria-label="Memperbarui HPL"
																className="mt-3 **:data-[slot=progress-indicator]:w-1/3 **:data-[slot=progress-indicator]:motion-safe:animate-[hpl-loading_1.4s_ease-in-out_infinite_alternate]"
															/>
														)}
													</div>
												)}
											</div>
											<section
												aria-label="Riwayat versi"
												className="rounded-xl bg-muted/30 p-3"
											>
												<h4 className="mb-2 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
													Riwayat versi
												</h4>
												{model.versions.map((version) => (
													<div
														key={version.revision}
														className="flex items-center justify-between gap-3 border-t border-dashed border-border/60 py-2 text-xs"
													>
														<p className="min-w-0">
															V{version.number} ·{" "}
															{new Date(version.importedAt).toLocaleString(
																"id-ID",
																{
																	timeZone: "Asia/Jakarta",
																	day: "2-digit",
																	month: "2-digit",
																	hour: "2-digit",
																	minute: "2-digit",
																},
															)}
														</p>
														{version.revision === model.activeRevision ? (
															<div className="flex shrink-0 items-center gap-2">
																{version.revision !== latest.revision && (
																	<Button
																		type="button"
																		variant="outline"
																		size="sm"
																		className="h-8 rounded-xl text-xs"
																		disabled={busy}
																		onClick={() =>
																			void openPreview(
																				model,
																				version.revision,
																				`${model.id}:${version.revision}`,
																			)
																		}
																	>
																		{previewButton ===
																			`${model.id}:${version.revision}` && (
																			<LoaderCircle
																				aria-hidden="true"
																				className="motion-safe:animate-spin"
																			/>
																		)}{" "}
																		Preview
																		<span className="sr-only">
																			{" "}
																			V{version.number}
																		</span>
																	</Button>
																)}
																<Badge
																	variant="outline"
																	style={activeStatusStyle}
																	className={
																		STATUS_BADGE_CLASS_NAME +
																		" rounded-full px-3 py-1 text-[10px] font-bold"
																	}
																>
																	AKTIF
																</Badge>
															</div>
														) : (
															<Button
																type="button"
																variant="outline"
																size="sm"
																className="h-8 shrink-0 rounded-xl text-xs"
																disabled={busy}
																onClick={() =>
																	void openPreview(
																		model,
																		version.revision,
																		`${model.id}:${version.revision}`,
																	)
																}
															>
																{previewButton ===
																	`${model.id}:${version.revision}` && (
																	<LoaderCircle
																		aria-hidden="true"
																		className="motion-safe:animate-spin"
																	/>
																)}{" "}
																Aktifkan
																<span className="sr-only">
																	{" "}
																	V{version.number}
																</span>
															</Button>
														)}
													</div>
												))}
											</section>
										</div>
									</details>
								</article>
							);
						})
					) : (
						<p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
							Tidak ada model yang ditemukan.
						</p>
					)}
					{!loading && models.length < total && (
						<Button
							type="button"
							variant="outline"
							className="rounded-full"
							disabled={loadingMore}
							onClick={() => {
								setLoadingMore(true);
								load(models.length)
									.catch((error) => setMessage(error.message))
									.finally(() => setLoadingMore(false));
							}}
						>
							{loadingMore ? "Memuat..." : "Muat lagi"}
						</Button>
					)}
				</section>
			</div>
			<Dialog
				open={Boolean(deactivating)}
				onOpenChange={(open) => {
					if (!open && !busy) setDeactivating(null);
				}}
			>
				<DialogContent showCloseButton={!busy}>
					<DialogTitle className="pr-8">Nonaktifkan model 3D?</DialogTitle>
					<DialogDescription>
						{deactivating?.name} tidak lagi muncul dalam pencarian aktif. Viewer
						old hanya tersedia jika data old ada. Versi yang belum diverifikasi
						harus diimport ulang sebelum dapat diaktifkan kembali.
					</DialogDescription>
					{message && (
						<p role="alert" className="text-sm text-destructive">
							{message}
						</p>
					)}
					<DialogFooter>
						<Button
							type="button"
							variant="outline"
							disabled={busy}
							onClick={() => setDeactivating(null)}
						>
							Batal
						</Button>
						<Button
							type="button"
							disabled={busy}
							onClick={() => {
								if (deactivating) void deactivate(deactivating);
							}}
						>
							{busy ? "Memproses…" : "Nonaktifkan"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
			{preview && (
				<section
					className="fixed inset-0 z-40 bg-background"
					aria-label="Preview versi model"
				>
					<div className="absolute inset-x-0 top-0 bottom-(--bottom-navigation-height)">
					<PanelViewerDetailPage
						id={preview.model.id}
						rooms={preview.rooms}
						trialRevision={preview.revision}
						selectionEnabled
						canvasBehindNavigation
						onReady={setReady}
						footer={
							preview.revision !== preview.model.activeRevision && (
								<div className="space-y-2">
									<label className="flex items-center gap-2 text-sm">
										<Checkbox
											checked={checked}
											disabled={!ready}
											onCheckedChange={setChecked}
											className="size-5 shrink-0"
										/>
										Sudah saya periksa dan sesuai dengan LBY
									</label>
									<Button
										className="w-full"
										disabled={!checked || !ready || busy}
										onClick={() => void activate()}
									>
										{busy && (
											<LoaderCircle
												aria-hidden="true"
												className="motion-safe:animate-spin"
											/>
										)}{" "}
										Gunakan versi ini
									</Button>
								</div>
							)
						}
					/>
					<div className="absolute inset-x-3 top-3 z-10 flex items-start gap-2">
						<Button
							variant="outline"
							className="bg-card text-card-foreground dark:bg-card"
							disabled={busy}
							onClick={() => setPreview(null)}
						>
							Kembali
						</Button>
						<span
							className="min-w-0 truncate rounded-lg border bg-card p-2 text-sm font-bold"
							title={preview.model.name}
						>
							{preview.model.name}
						</span>
					</div>
					</div>
				</section>
			)}
		</main>
	);
}
