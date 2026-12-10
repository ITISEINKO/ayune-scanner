import { NextResponse } from "next/server";
import { db, getPpicAccess, isPpicSuperAdmin } from "@/lib/db";
import { getPanelProject } from "@/lib/projects";
import { clickUpToken, getAppSession } from "@/lib/session";
import { isPpicStatus, type MemberTodayScan } from "@/types/ppic";

export async function GET(request: Request) {
	try {
		const userId = (await getAppSession())?.user_id;
		if (!userId) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
		if (!(await isPpicSuperAdmin(userId))) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
		const memberId = new URL(request.url).searchParams.get("user_id")?.trim();
		if (!memberId) return NextResponse.json({ error: "INVALID_REQUEST" }, { status: 400 });
		if (!(await getPpicAccess(memberId))) return NextResponse.json({ error: "MEMBER_NOT_FOUND" }, { status: 404 });

		const now = Date.now();
		const start = Math.floor((now + 25_200_000) / 86_400_000) * 86_400_000 - 25_200_000;
		const args = [memberId, start / 1000, Math.floor(now / 1000)];
		const [counts, latest] = await db.batch([
			{ sql: "SELECT status, COUNT(*) AS count FROM ppic_scan_history WHERE clickup_user_id = ? AND unixepoch(scanned_at) >= ? AND unixepoch(scanned_at) <= ? GROUP BY status", args },
			{ sql: "SELECT scanned_at, project_task_id FROM ppic_scan_history WHERE clickup_user_id = ? AND unixepoch(scanned_at) >= ? AND unixepoch(scanned_at) <= ? ORDER BY unixepoch(scanned_at) DESC, id DESC LIMIT 1", args },
		], "read");
		const statuses: MemberTodayScan["statuses"] = [];
		for (const row of counts.rows) {
			const status = isPpicStatus(row.status) ? row.status : "OTHER";
			const existing = statuses.find((item) => item.status === status);
			if (existing) existing.count += Number(row.count);
			else statuses.push({ status, count: Number(row.count) });
		}
		const row = latest.rows[0];
		let projectName: string | null = null;
		if (row?.project_task_id) {
			try {
				const token = await clickUpToken();
				if (token) projectName = (await getPanelProject(token, String(row.project_task_id))).name ?? null;
			} catch { /* Scan counts remain available if the project cannot be loaded. */ }
		}
		const result: MemberTodayScan = {
			total: statuses.reduce((sum, item) => sum + item.count, 0),
			statuses,
			latest: row ? { scannedAt: String(row.scanned_at), projectName } : null,
		};
		return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
	} catch {
		return NextResponse.json({ error: "DATABASE_ERROR" }, { status: 502 });
	}
}
