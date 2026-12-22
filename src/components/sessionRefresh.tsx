"use client";

import * as Ably from "ably";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

export function SessionRefresh({
	refreshAfter,
	refreshedAt,
	userId,
}: {
	refreshAfter: number;
	refreshedAt: number;
	userId: string | null;
}) {
	// A boolean, not the pathname: depending on the path reopened the realtime connection on every navigation.
	const onLogin = usePathname() === "/login";
	const router = useRouter();

	useEffect(() => {
		if (onLogin) return;
		let closed = false;
		let timeout: number;
		const refresh = async (redirectToState = false) => {
			try {
				const response = await fetch("/api/auth/refresh", { cache: "no-store" });
				if (response.status === 401 && !closed) {
					router.replace("/login");
					return;
				}
				if (!response.ok || closed || !redirectToState) return;
				const data = (await response.json()) as { path?: unknown };
				if (typeof data.path === "string") router.replace(data.path);
				router.refresh();
			} catch (error) {
				if (!closed) console.error("Session refresh failed", error);
			} finally {
				if (!closed) {
					window.clearTimeout(timeout);
					timeout = window.setTimeout(() => void refresh(), 15 * 60 * 1000);
				}
			}
		};
		timeout = window.setTimeout(() => {
			void refresh();
		}, refreshAfter);
		if (!userId) return () => { closed = true; window.clearTimeout(timeout); };
		const realtime = new Ably.Realtime({ authUrl: "/api/ably/token" });
		const channel = realtime.channels.get(`ppic:member:${userId}`);
		const onSessionUpdated = () => void refresh(true);
		void channel.subscribe("session-updated", onSessionUpdated).catch((error) => {
			if (!closed) console.error(error);
		});
		return () => {
			closed = true;
			window.clearTimeout(timeout);
			channel.unsubscribe("session-updated", onSessionUpdated);
			realtime.close();
		};
	}, [onLogin, refreshAfter, refreshedAt, router, userId]);

	return null;
}
