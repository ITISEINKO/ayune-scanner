import { NextResponse } from "next/server";
import { getPpicAccess, getPpicMemberScanSummary } from "@/lib/db";
import { clickUpUserId, getAppSession } from "@/lib/session";

export async function GET(request: Request) {
	try {
		const userId = (await getAppSession())?.user_id ?? (await clickUpUserId());
		if (!userId)
			return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
		if ((await getPpicAccess(userId))?.role !== "MEMBER")
			return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
		const period = new URL(request.url).searchParams.get("period") ?? "7";
		if (period !== "7" && period !== "30")
			return NextResponse.json({ error: "INVALID_SUMMARY_FILTER" }, { status: 400 });
		const summary = await getPpicMemberScanSummary(userId, period);
		return NextResponse.json(summary, {
			headers: { "Cache-Control": "private, no-store" },
		});
	} catch {
		return NextResponse.json({ error: "DATABASE_ERROR" }, { status: 502 });
	}
}
