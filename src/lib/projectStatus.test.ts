import assert from "node:assert/strict";
import { applyProjectStatusChanges, countsFor, scannableProjectComponents } from "./projectStatus.ts";
import type { ProjectDashboard } from "../types/project.ts";

const dashboard: ProjectDashboard = {
	project: {
		task_id: "project",
		name: "Project",
		custom_id: null,
		startDate: null,
		dueDate: null,
	},
	items: [
		{
			id: "item",
			name: "Item",
			components: [
				{ id: "keep", serialNumber: null, name: "Keep", status: null, history: [] },
				{ id: "delete", serialNumber: null, name: "Delete", status: null, history: [] },
			],
		},
	],
	recentHistory: [],
	memberContribution: [],
	memberNames: {},
	statusUpdatedAt: 1,
	currentStatusDurationMinutes: null,
	currentStatusStartedAt: null,
};

const updated = applyProjectStatusChanges(dashboard, [
	{ componentTaskId: "keep", status: "BARANG_DITERIMA", updatedAt: 2 },
	{ componentTaskId: "delete", status: "DIHAPUSKAN", updatedAt: 3 },
]);

assert.equal(updated.items[0].components.length, 1);
assert.equal(updated.items[0].components[0].status, "BARANG_DITERIMA");
assert.equal(updated.statusUpdatedAt, 3);

const eligible = scannableProjectComponents({ ...dashboard, items: [
	{ id: "a", name: "Panels", components: [
		{ id: "1", serialNumber: "123", name: "One", status: null, history: [] },
		{ id: "2", serialNumber: "456", name: "Two", status: "DALAM_PROSES_RETUR", history: [] },
		{ id: "3", serialNumber: " ", name: "No serial", status: "BARANG_DITERIMA", history: [] },
	] },
	{ id: "b", name: "HARDWARE LIST", components: [{ id: "4", serialNumber: "789", name: "Hardware", status: null, history: [] }] },
] });
assert.equal(eligible.length, 2);
assert.equal(countsFor(eligible).get("UNSCANNED"), 1);
assert.equal(countsFor(eligible).get("DALAM_PROSES_RETUR"), 1);
