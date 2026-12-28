import { PanelLocationLoader } from "@/features/panel-viewer/PanelLocationLoader";

// Generic on purpose: every page under this layout inherits it, so it must not look like one specific page.
export default function Loading() {
	return (
		<main className="flex min-h-dvh bg-background">
			<PanelLocationLoader message="Memuat…" />
		</main>
	);
}
