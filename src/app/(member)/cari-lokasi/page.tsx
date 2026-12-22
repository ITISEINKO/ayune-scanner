import { SearchPanelLocationPage } from "@/features/member/SearchPanelLocationPage";
import { notFound } from "next/navigation";
import { getPanelLocation } from "@/lib/panelLocationSnapshot";
import { getAppSession } from "@/lib/session";
import {
	listTrialModels,
	readTrialRooms,
	searchTrialPanels,
} from "@/lib/trialPublicModels";
import type { PanelLocationView } from "@/types/panelLocation";
import type { TrialPanelMatch } from "@/types/publicModel";

export const metadata = { title: "Cari lokasi panel | Production Scanner" };

const CariLokasi = async ({
	searchParams,
}: {
	searchParams: Promise<{ barcode?: string; model?: string; source?: string }>;
}) => {
	// Started now, awaited at the end: the session lookup is several remote round trips and nothing below needs it.
	const sessionLookup = getAppSession();
	sessionLookup.catch(() => {}); // the await below reports it; this only covers an earlier notFound()
	const { barcode = "", model, source } = await searchParams;
	if (typeof barcode !== "string" || barcode.length > 100) notFound();
	if (source !== undefined && source !== "old") notFound();
	const serialNumber = barcode.trim();
	let location: PanelLocationView | null = null;
	let errorMessage = "";
	let trialMatches: TrialPanelMatch[] = [];
	let models: Awaited<ReturnType<typeof listTrialModels>> = [];
	let selectedModel: {
		id: string;
		name: string;
		revision: string;
		rooms: { id: string; name: string }[];
	} | null = null;
	if (!serialNumber) {
		models = (await listTrialModels()).filter((item) => item.activeRevision);
		if (model) {
			const selected = models.find((item) => item.id === model);
			if (!selected?.activeRevision) notFound();
			try {
				selectedModel = {
					id: selected.id,
					name: selected.name,
					revision: selected.activeRevision,
					rooms: await readTrialRooms(selected.id, selected.activeRevision),
				};
			} catch (error) {
				if (!(error instanceof Error) || error.message !== "REVISION_NOT_FOUND")
					throw error;
				errorMessage = `Data model "${selected.name}" tidak ditemukan. Hubungi drafter untuk mengimpor ulang model ini.`;
			}
		}
	}
	if (serialNumber) {
		if (source !== "old")
			try {
				const [matches, models] = await Promise.all([
					searchTrialPanels(serialNumber, true),
					listTrialModels(),
				]);
				const resolved = await Promise.all(
					matches.map(async (match) => {
						const revision = models.find(
							(model) =>
								model.id === match.modelId &&
								model.activeRevision === match.revision,
						)?.activeRevision;
						const rooms = revision
							? await readTrialRooms(match.modelId, revision)
							: null;
						// The search row was written from this snapshot in the same import batch, so it already places the panel in this room.
						const room = rooms?.find((item) => item.id === match.roomId);
						if (!revision || !room)
							throw new Error("ACTIVE_MODEL_CHANGED_OR_INVALID");
						return { ...match, revision, roomName: room.name };
					}),
				);
				trialMatches = resolved;
			} catch (error) {
				console.error("Pencarian model trial gagal:", error);
				errorMessage = "Model aktif belum dapat diperiksa. Coba lagi sebentar.";
			}
		if (source !== "old" && !trialMatches.length && !errorMessage)
			errorMessage = "Serial tidak ditemukan pada model 3D aktif.";
		if (source === "old") {
			try {
				location = await getPanelLocation("", serialNumber);
				if (!location)
					errorMessage =
						"Lokasi panel untuk serial ini belum tersedia. Periksa serial atau hubungi drafter untuk mengunggah model LBY.";
			} catch (cause) {
				errorMessage =
					cause instanceof Error && cause.message === "LOCATION_AMBIGUOUS"
						? "Serial ditemukan di beberapa model aktif. Hubungi admin untuk memeriksa model LBY."
						: "Lokasi panel belum dapat dimuat. Coba lagi sebentar.";
			}
		}
	}
	return (
		<SearchPanelLocationPage
			key={serialNumber || model || "search"}
			serialNumber={serialNumber}
			location={location}
			errorMessage={errorMessage}
			trialMatches={trialMatches}
			models={models.map(({ id, name }) => ({ id, name }))}
			selectedModel={selectedModel}
			oldSource={source === "old"}
			hasNavigation={Boolean(await sessionLookup)}
		/>
	);
};

export default CariLokasi;
