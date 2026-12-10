"use client";

import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { STATUS_COLOR_CONFIG } from "@/lib/colorStatusConfig";
import type { MemberScanSummary, MemberTodayScan as TodayScan } from "@/types/ppic";

export function MemberTodayScan({ memberId }: { memberId: string }) {
	const { data, isPending, isError, refetch } = useQuery({
		queryKey: ["admin-member-today-scans", memberId],
		staleTime: 0,
		queryFn: async ({ signal }): Promise<TodayScan> => {
			const response = await fetch(`/api/admin/users/today-scans?${new URLSearchParams({ user_id: memberId })}`, { signal, cache: "no-store" });
			if (!response.ok) throw new Error("today-scans");
			return response.json();
		},
	});
	const chart = useQuery({
		queryKey: ["member-scan-summary", memberId, "7"],
		staleTime: 0,
		queryFn: async ({ signal }): Promise<MemberScanSummary> => {
			const response = await fetch(`/api/panel/members/summary?${new URLSearchParams({ user_id: memberId, period: "7" })}`, { signal, cache: "no-store" });
			if (!response.ok) throw new Error("summary");
			return response.json();
		},
	});
	const peak = Math.max(1, ...(chart.data?.days.map((day) => day.count) ?? []));
	return (
		<div className="space-y-4 px-6 py-4" aria-busy={isPending}>
			{isPending ? <div role="status" aria-label="Memuat aktivitas hari ini" className="space-y-3"><Skeleton className="h-24 rounded-2xl" /><Skeleton className="h-28 rounded-2xl" /></div> : isError ? (
				<div role="alert" className="rounded-2xl border p-4 text-sm"><p>Gagal memuat aktivitas hari ini.</p><Button variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>Coba lagi</Button></div>
			) : data && <>
				<section className="rounded-2xl bg-card p-4"><h3 className="text-sm text-muted-foreground">Total scan hari ini</h3><p className="mt-1 text-4xl font-bold tabular-nums">{data.total.toLocaleString("id-ID")}</p><p className="mt-1 text-xs text-muted-foreground">Termasuk scan berulang · WIB</p></section>
				<section className="rounded-2xl bg-card p-4"><h3 className="text-sm font-semibold">Project terakhir di-scan</h3>{data.latest ? <><p className="mt-2 break-words">{data.latest.projectName ?? "Nama project tidak tersedia"}</p><p className="mt-1 text-xs text-muted-foreground">Scan terakhir {new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit" }).format(new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(data.latest.scannedAt) ? data.latest.scannedAt : `${data.latest.scannedAt.replace(" ", "T")}Z`))} WIB</p></> : <p className="mt-2 text-sm text-muted-foreground">Belum ada scan hari ini.</p>}</section>
				<section className="space-y-2" aria-labelledby="today-scan-chart-heading">
					<div className="flex items-center justify-between px-1"><h3 id="today-scan-chart-heading" className="text-xs font-bold tracking-wide text-muted-foreground uppercase">Scan per hari</h3><span className="text-xs text-muted-foreground">7 hari terakhir</span></div>
					<div className="rounded-3xl bg-card p-4">
						{chart.isPending ? <Skeleton className="h-36 rounded-2xl" /> : chart.isError ? <div role="alert" className="text-sm"><p>Gagal memuat grafik scan.</p><Button variant="outline" size="sm" className="mt-3" onClick={() => void chart.refetch()}>Coba lagi</Button></div> : <div className="flex h-36 gap-2">{chart.data.days.map((day, index) => <div key={day.date} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1" aria-label={`${day.date}: ${day.count} scan`}><span className="text-[10px] tabular-nums text-muted-foreground">{day.count}</span><div className={`w-full max-w-9 rounded-t-md ${index === chart.data.days.length - 1 ? "bg-accent" : "bg-muted"}`} style={{ height: `${(day.count / peak) * 96}px`, minHeight: 2 }} /><span className="whitespace-nowrap text-[10px] text-muted-foreground">{new Intl.DateTimeFormat("id-ID", { weekday: "short", timeZone: "Asia/Jakarta" }).format(new Date(`${day.date}T00:00:00+07:00`))}</span></div>)}</div>}
					</div>
				</section>
				<section className="space-y-2"><h3 className="px-1 text-xs font-bold tracking-wide text-muted-foreground uppercase">Scan per status hari ini</h3><div className="rounded-2xl bg-card p-4">{data.statuses.length ? <ul className="space-y-3">{data.statuses.map(({ status, count }) => <li key={status} className="flex items-center gap-2 text-sm"><span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: STATUS_COLOR_CONFIG[status].color }} /><span className="flex-1">{STATUS_COLOR_CONFIG[status].shortLabel}</span><strong className="tabular-nums">{count.toLocaleString("id-ID")}</strong></li>)}</ul> : <p className="text-sm text-muted-foreground">Belum ada scan hari ini.</p>}</div></section>
			</>}
		</div>
	);
}
