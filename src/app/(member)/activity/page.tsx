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
		: await getPpicScanHistory(session.user_id, undefined, 0, since);
	return (
		<MemberActivityPage
			key={activeTab}
			history={activeTab === "activity" ? rows.slice(0, MEMBER_ACTIVITY_PAGE_SIZE) : []}
			initialHasMore={activeTab === "activity" && rows.length > MEMBER_ACTIVITY_PAGE_SIZE}
			activeTab={activeTab}
			todayHistory={activeTab === "summary" ? rows : []}
		/>
	);
};

export default MemberActivity;
