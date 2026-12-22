import { ProfileLayout } from "@/features/profile";
import { getAppSession } from "@/lib/session";
import { getProfile } from "@/features/profile/getProfile";

export async function AdminProfilePage() {
	// Together: the profile row loads while the access check runs.
	const [session, profile] = await Promise.all([getAppSession(), getProfile()]);
	return <ProfileLayout role={session?.role ?? "SUPER_ADMIN"} initialProfile={profile} adminWorkspace />;
}
