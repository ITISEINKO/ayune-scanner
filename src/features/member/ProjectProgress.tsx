import { STATUS_COLOR_CONFIG } from "@/lib/colorStatusConfig";
import {
	countsFor,
	scannableProjectComponents,
	trackingStatuses,
} from "@/lib/projectStatus";
import type { ProjectDashboard } from "@/types/project";

export async function ProjectProgress({
	dashboardPromise,
}: {
	dashboardPromise: Promise<ProjectDashboard>;
}) {
	try {
		const components = scannableProjectComponents(await dashboardPromise);
		const counts = countsFor(components);
		const total = components.length;
		const unscanned = counts.get("UNSCANNED") ?? 0;
		const scanned = total - unscanned;
		return (
			<div className="mt-4">
				<div className="flex flex-wrap items-baseline gap-x-2 text-xs">
					<strong className="text-2xl leading-none text-primary">
						{total ? Math.floor((scanned / total) * 100) : 0}%
					</strong>
					<span>
						{scanned} sudah · {unscanned} belum
					</span>
				</div>
				<div
					className="mt-2 flex h-2 overflow-hidden rounded-full bg-white"
					role="img"
					aria-label={trackingStatuses
						.map(
							(status) =>
								`${STATUS_COLOR_CONFIG[status].label}: ${counts.get(status) ?? 0}`,
						)
						.join(", ")}
				>
					{trackingStatuses
						.filter((status) => status !== "UNSCANNED")
						.map((status) => {
							const color = STATUS_COLOR_CONFIG[status];
							return (
								<span
									key={status}
									style={{
										width: `${total ? ((counts.get(status) ?? 0) / total) * 100 : 0}%`,
										backgroundColor: color.color,
									}}
								/>
							);
						})}
				</div>
			</div>
		);
	} catch {
		return (
			<p className="mt-4 text-xs">
				Progress tidak dapat dimuat. Muat ulang halaman untuk mencoba lagi.
			</p>
		);
	}
}
