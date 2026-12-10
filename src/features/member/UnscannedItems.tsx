import { getProjectDashboard } from "@/lib/projectDashboard";
import { isSupportingGroup, trackingStatusOf } from "@/lib/projectStatus";
import { clickUpToken } from "@/lib/session";
import { STATUS_BADGE_CLASS_NAME, STATUS_COLOR_CONFIG } from "@/lib/colorStatusConfig";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { ChevronRight } from "lucide-react";
import type { CSSProperties } from "react";
import type { ProjectDashboard, SelectedProject } from "@/types/project";

export async function UnscannedItems({ project, dashboardPromise }: { project: SelectedProject; dashboardPromise?: Promise<ProjectDashboard> }) {
	try {
		const dashboard = await (dashboardPromise ?? (async () => {
			const token = await clickUpToken();
			if (!token) throw new Error("UNAUTHORIZED");
			return getProjectDashboard(token, project);
		})());
		const items = dashboard.items.flatMap((group) =>
			isSupportingGroup(group.name) ? [] : group.components.filter(
				(item) => item.serialNumber?.trim() && trackingStatusOf(item.status) === "UNSCANNED",
			).map((item) => ({ ...item, group: group.name })),
		);
		return (
			<Drawer showSwipeHandle>
				<DrawerTrigger className="mt-4 flex w-full items-center justify-between rounded-2xl bg-card p-4 text-left font-bold">
					Belum discan ({items.length}) <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
				</DrawerTrigger>
				<DrawerContent className="[--drawer-inset:0px]! mx-auto max-w-lg rounded-t-3xl bg-background">
					<DrawerHeader className="gap-2 text-left!">
						<DrawerTitle className="text-lg font-bold">Belum discan</DrawerTitle>
						<DrawerDescription>{items.length} item belum discan</DrawerDescription>
					</DrawerHeader>
					{items.length ? <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-4">
						{items.map((item) => <li key={item.id} className="flex items-center gap-3 rounded-2xl bg-card px-3 py-3">
							<span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: STATUS_COLOR_CONFIG.UNSCANNED.color }} />
							<div className="min-w-0 flex-1"><p className="wrap-break-word text-sm font-bold">{item.serialNumber}</p><p className="wrap-break-word text-xs text-muted-foreground">{item.name}</p><p className="wrap-break-word text-xs text-muted-foreground">{item.group}</p></div>
							<Badge variant="outline" className={`h-auto rounded-full px-2 py-1 ${STATUS_BADGE_CLASS_NAME}`} style={{ "--status-color": STATUS_COLOR_CONFIG.UNSCANNED.color, "--status-text-color": STATUS_COLOR_CONFIG.UNSCANNED.textColor } as CSSProperties}>{STATUS_COLOR_CONFIG.UNSCANNED.shortLabel}</Badge>
						</li>)}
					</ul> : <p className="p-4 text-sm text-muted-foreground">Tidak ada item yang belum discan.</p>}
					<DrawerFooter><DrawerClose render={<Button variant="outline" />}>Tutup</DrawerClose></DrawerFooter>
				</DrawerContent>
			</Drawer>
		);
	} catch {
		return <p className="mt-4 text-sm text-muted-foreground">Daftar item belum discan tidak dapat dimuat. Muat ulang halaman untuk mencoba lagi.</p>;
	}
}
