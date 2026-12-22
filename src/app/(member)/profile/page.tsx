import { hasPpicAdminAccess } from "@/types/ppic";
import { MemberProfilePage } from "@/features/profile/MemberProfilePage";
import { redirect } from "next/navigation";
import { getAppSession } from "@/lib/session";
import { getProfile } from "@/features/profile/getProfile";

const Profile = async () => {
	// Started first so the profile row loads while the access check runs.
	const profile = getProfile();
	profile.catch(() => {}); // the await below reports it; this only covers the redirect
	if (hasPpicAdminAccess((await getAppSession())?.role)) redirect("/admin/profile");
	return <MemberProfilePage profile={await profile} />;
};

export default Profile;
