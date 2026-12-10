import { Suspense } from "react";
import { UnscannedItems } from "@/features/member/UnscannedItems";
import { MemberScannerPage } from "@/features/member/MemberScannerPage";
import {
	getAppSession,
	requirePpicStatusAccess,
	requireSelectedMemberProject,
} from "@/lib/session";

const TerpasangDigunakan = async () => {
	const project = await requireSelectedMemberProject();
	await requirePpicStatusAccess("TERPASANG_DIGUNAKAN");
	const allowedStatuses = (await getAppSession())?.allowed_status ?? [];
	return <MemberScannerPage project={project} allowedStatuses={allowedStatuses}><Suspense fallback={<p className="mt-4 text-sm">Memuat item belum discan...</p>}><UnscannedItems project={project} /></Suspense></MemberScannerPage>;
};

export default TerpasangDigunakan;
