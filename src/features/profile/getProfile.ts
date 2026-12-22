import { getPpicProfile } from "@/lib/db";
import { getAppSession, getClickUpIdentity } from "@/lib/session";

export async function getProfile() {
	const identity = await getClickUpIdentity();
	// Each query is a remote round trip (~100 ms), so the profile row loads alongside the access check.
	const [session, profile] = await Promise.all([
		getAppSession(),
		identity ? getPpicProfile(identity.user_id) : null,
	]);
	return {
		email: profile?.email ?? null,
		displayName: profile?.displayName ?? null,
		role: session?.role ?? null,
		allowedStatuses: session?.allowed_status ?? null,
	};
}
