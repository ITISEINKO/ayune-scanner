import { ProjectDetailPage } from "@/features/admin/ProjectDetailPage";
import { CompletedProjectDetailPage } from "@/features/admin/CompletedProjectDetailPage";
import {
	getCompletedProjectDashboard,
	getProjectDashboard,
} from "@/lib/projectDashboard";
import { hasPpicAdminAccess } from "@/types/ppic";
import {
	clickUpToken,
	getAppSession,
	requireSelectedAdminProject,
} from "@/lib/session";
import type { SelectedProject } from "@/types/project";
import { redirect } from "next/navigation";

export const maxDuration = 60;

export default async function ProjectDetail({
	searchParams,
}: {
	searchParams: Promise<{ task_id?: string; review?: string }>;
}) {
	const params = await searchParams;
	const taskId = params.task_id?.trim();
	const [project, token] = await Promise.all([
		taskId
			? Promise.resolve<SelectedProject>({
					task_id: taskId,
					name: null,
					custom_id: null,
				})
			: requireSelectedAdminProject(),
		clickUpToken(),
	]);
	if (!token) redirect("/login");
	const session = await getAppSession();
	if (!session) redirect("/login");
	// The session's role was read from the database in this same request, so a second role query adds only latency.
	if (!hasPpicAdminAccess(session.role)) redirect("/unauthorized");
	try {
		const dashboard = await (params.review === "completed"
			? getCompletedProjectDashboard(token, project)
			: getProjectDashboard(token, project));
		return dashboard.completion &&
			dashboard.project.status?.toLowerCase() === "complete" ? (
			<CompletedProjectDetailPage dashboard={dashboard} />
		) : (
			<ProjectDetailPage dashboard={dashboard} />
		);
	} catch {
		return (
			<ProjectDetailPage error="Dashboard project tidak dapat dimuat. Coba lagi." />
		);
	}
}
