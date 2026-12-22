import { hasPpicAdminAccess } from "@/types/ppic";
import { after, NextResponse } from "next/server";
import {
	clearProjectSerialCache,
	preloadProjectSerialCache,
} from "@/lib/projectSerialCache";
import { getPanelProject } from "@/lib/projects";
import { ppicStatusPath } from "@/lib/produksiPanel";
import {
	clickUpUserId,
	clickUpToken,
	encodeSelectedProject,
	PPIC_SELECTED_PROJECT_COOKIE,
	getAppSession,
	selectedProject,
} from "@/lib/session";
import { getPpicAccess } from "@/lib/db";
import type { SelectedProject } from "@/types/project";

const error = (status: number, code: string) =>
	NextResponse.json({ ok: false, error: code }, { status });

const projectSession = async () => {
	const session = await getAppSession();
	if (session && (hasPpicAdminAccess(session.role) || session.allowed_status)) return session;
	const userId = await clickUpUserId();
	const access = userId ? await getPpicAccess(userId) : null;
	return userId && hasPpicAdminAccess(access?.role)
		? { user_id: userId, role: access.role, allowed_status: null }
		: null;
};

const selectionCookie = (response: NextResponse, value: string) => {
	response.cookies.set(PPIC_SELECTED_PROJECT_COOKIE, value, {
		httpOnly: true,
		secure: process.env.NODE_ENV === "production",
		sameSite: "lax",
		path: "/",
		maxAge: 9 * 60 * 60,
	});
};

export async function GET() {
	const session = await projectSession();
	if (!session) return error(401, "UNAUTHORIZED");
	return NextResponse.json({ project: await selectedProject(session.user_id) });
}

export async function POST(request: Request) {
	// Both need several database round trips; started together so the tap waits for the slower one, not their sum.
	const tokenLookup = clickUpToken();
	tokenLookup.catch(() => {}); // awaited below; this only covers the early returns
	const session = await projectSession();
	if (!session) return error(401, "UNAUTHORIZED");
	let taskId = "";
	const formSubmission = request.headers
		.get("content-type")
		?.includes("application/x-www-form-urlencoded");
	try {
		if (formSubmission) {
			const form = await request.formData();
			taskId = typeof form.get("task_id") === "string" ? String(form.get("task_id")).trim() : "";
		} else {
			const body = (await request.json()) as { task_id?: unknown };
			taskId = typeof body.task_id === "string" ? body.task_id.trim() : "";
		}
	} catch {
		return error(400, "INVALID_PROJECT");
	}
	if (!taskId) return error(400, "INVALID_PROJECT");
	const token = await tokenLookup;
	if (!token) return error(401, "UNAUTHORIZED");
	try {
		// One task request instead of re-downloading every in-progress project to find this one.
		// shortcut: unlike the list, this accepts an archived task that is still "in progress"; check `archived` if that must be blocked.
		const project = await getPanelProject(token, taskId).catch((cause) => {
			if (cause instanceof Error && cause.message === "INVALID_PROJECT") return null;
			throw cause;
		});
		if (project?.status?.status?.toLowerCase() !== "in progress")
			return error(403, "PROJECT_NOT_AVAILABLE");
		const selection: SelectedProject = {
			task_id: project.id,
			name: project.name ?? null,
			custom_id: project.custom_id ?? null,
		};
		const cookie = encodeSelectedProject(session.user_id, selection);
		if (!cookie) return error(500, "SESSION_ERROR");
		const path =
			hasPpicAdminAccess(session.role)
				? "/admin/project"
				: ppicStatusPath(session.allowed_status![0]);
		const response = formSubmission
			? NextResponse.redirect(new URL(path, request.url), 303)
			: NextResponse.json({ ok: true, project: selection, path });
		selectionCookie(response, cookie);
		if (session.role === "MEMBER")
			after(async () => {
				try {
					await clearProjectSerialCache(project.id);
					await preloadProjectSerialCache(token, project);
				} catch (error) {
					console.error("Project serial cache preload failed", {
						projectId: project.id,
						error: error instanceof Error ? error.message : String(error),
					});
				}
			});
		return response;
	} catch (cause) {
		const code = cause instanceof Error ? cause.message : "CLICKUP_ERROR";
		return error(code === "RATE_LIMITED" ? 429 : 502, code);
	}
}

export async function DELETE() {
	const session = await projectSession();
	if (!session) return error(401, "UNAUTHORIZED");
	const response = NextResponse.json({ ok: true });
	response.cookies.set(PPIC_SELECTED_PROJECT_COOKIE, "", {
		path: "/",
		maxAge: 0,
	});
	return response;
}
