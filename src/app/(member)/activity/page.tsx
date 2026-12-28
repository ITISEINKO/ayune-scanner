import { redirect } from "next/navigation";
import { MemberActivityPage } from "@/features/member/MemberActivityPage";
import { getPpicScanHistory } from "@/lib/db";
import { clickUpUserId, getAppSession } from "@/lib/session";
import { MEMBER_ACTIVITY_PAGE_SIZE } from "@/types/ppic";

const MemberActivity = async ({
	searchParams,
}: {
	searchParams: Promise<{ tab?: string }>;
}) => {
	const session = await getAppSession();
	if (!session) redirect(await clickUpUserId() ? "/unauthorized" : "/login");
	const activeTab =
		(await searchParams).tab === "activity" ? "activity" : "summary";
	const since = new Date(Math.floor((Date.now() + 25_200_000) / 86_400_000) * 86_400_000 - 25_200_000)
		.toISOString().slice(0, 19).replace("T", " ");
	const rows = activeTab === "activity"
		? await getPpicScanHistory(session.user_id, MEMBER_ACTIVITY_PAGE_SIZE + 1)
		: [];
	// null = failed: only the "Hari ini" card shows the error, the rest of the page still works.
	const todayHistory = activeTab === "summary"
		? await getPpicScanHistory(session.user_id, undefined, 0, since).catch((error) => {
				console.error("Scan hari ini gagal dimuat:", error);
				return null;
			})
		: [];
	return (
		<MemberActivityPage
			key={activeTab}
			history={rows.slice(0, MEMBER_ACTIVITY_PAGE_SIZE)}
			initialHasMore={rows.length > MEMBER_ACTIVITY_PAGE_SIZE}
			activeTab={activeTab}
			todayHistory={todayHistory}
		/>
	);
};

export default MemberActivity;
