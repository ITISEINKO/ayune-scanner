import { Suspense } from "react";
import { UnscannedItems } from "@/features/member/UnscannedItems";
import { MemberScannerPage } from "@/features/member/MemberScannerPage";
import { ProjectProgress } from "@/features/member/ProjectProgress";
import { getProjectDashboard } from "@/lib/projectDashboard";
import {
	clickUpToken,
	getAppSession,
	requirePpicStatusAccess,
	requireSelectedMemberProject,
} from "@/lib/session";

const BarangDIterima = async () => {
	const project = await requireSelectedMemberProject();
	await requirePpicStatusAccess("BARANG_DITERIMA");
	const allowedStatuses = (await getAppSession())?.allowed_status ?? [];
	const dashboardPromise = (async () => {
		const token = await clickUpToken();
		if (!token) throw new Error("UNAUTHORIZED");
		return getProjectDashboard(token, project);
	})();
	return (
		<MemberScannerPage
			project={project}
			allowedStatuses={allowedStatuses}
			progress={
				<Suspense fallback={<p className="mt-4 text-xs">Memuat progress...</p>}>
					<ProjectProgress dashboardPromise={dashboardPromise} />
				</Suspense>
			}
		>
			<Suspense
				fallback={<p className="mt-4 text-sm">Memuat item belum discan...</p>}
			>
				<UnscannedItems project={project} dashboardPromise={dashboardPromise} />
			</Suspense>
		</MemberScannerPage>
	);
};

export default BarangDIterima;
