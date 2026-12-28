const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const ts = require("typescript");
const THREE = require("three");
let scene;
class Renderer {
	domElement = { addEventListener() {}, removeEventListener() {}, remove() {}, dataset: {} };
	setPixelRatio() {} setSize() {} render(value) { scene = value; } dispose() {}
}
class Controls {
	target = new THREE.Vector3();
	addEventListener() {} update() {} dispose() {}
}
const source = ts.transpileModule(readFileSync("src/features/panel-viewer/panelViewer.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const viewerModule = {};
runInNewContext(source, { exports: viewerModule, require: (name) => name === "three" ? { ...THREE, WebGLRenderer: Renderer } : { OrbitControls: Controls }, window: { devicePixelRatio: 1, innerWidth: 400 }, document: { createElement: () => ({ getContext: () => null }) }, ResizeObserver: class { observe() {} disconnect() {} }, cancelAnimationFrame() {} });
const part = (id, doubleFace) => ({ id, doubleFace, hplFrontNormal: [0, 0, 1], number: "", position: [0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 1, 10, 0, 1, 0, 10, 1], index: [0, 2, 1, 3, 4, 5], isDoor: false, doorOpenType: null, hinges: [] });
(async () => {
	const viewer = await viewerModule.createPanelViewer({ appendChild() {} }, [part("double", true), part("single", false), part("unknown", undefined), { ...part("missing-direction", true), hplFrontNormal: undefined }, { ...part("mirrored", true), index: [0, 1, 2, 3, 5, 4] }, { ...part("either", true), hplFrontNormal: [] }], "model", "revision");
	const groups = scene.children.filter((child) => child.isGroup);
	const original = groups.map((group) => group.children[0].material);
	const settings = { hideDoors: false, xray: false, numbers: false, explode: 0, doubleFace: true };
	viewer.apply(settings);
	assert.equal(groups[0].children[0].material[1].color.getHex(), 0x0755cf);
	assert.equal(groups[0].children[0].material[2].color.getHex(), 0xe3d900);
	assert.deepEqual(groups[0].children[0].geometry.groups.map((group) => group.materialIndex), [2, 1]);
	assert.deepEqual(groups[4].children[0].geometry.groups.map((group) => group.materialIndex), [2, 1], "inside-out triangles keep side 1 on the same face");
	assert.deepEqual(groups[5].children[0].geometry.groups.map((group) => group.materialIndex), [3]);
	assert.equal(groups[5].children[0].material[3].color.getHex(), 0x808080);
	assert.equal(groups[1].children[0].material, original[1]);
	assert.equal(groups[2].children[0].material, original[2]);
	assert.equal(groups[3].children[0].material, original[3]);
	viewer.apply({ ...settings, doubleFace: false });
	assert.equal(groups[0].children[0].material, original[0]);
	viewer.dispose();
	// Dimension lines: a 1681 x 1151 x 19 panel rotated 30 degrees must still measure its own edges.
	const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? 1151 : 0, i & 2 ? 19 : 0, i & 4 ? 1681 : 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 6).addScalar(50));
	const box = { ...part("box", false), position: corners.flatMap((corner) => corner.toArray()), index: [0, 1, 3, 0, 3, 2, 4, 7, 5, 4, 6, 7, 0, 5, 1, 0, 4, 5, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3] };
	const measured = (target) => { const p = target.children.find((child) => child.isGroup && child.children[0]?.isLineSegments).children[0].geometry.getAttribute("position"); return [0, 2, 4].map((i) => Math.round(new THREE.Vector3().fromBufferAttribute(p, i).distanceTo(new THREE.Vector3().fromBufferAttribute(p, i + 1)))); };
	const dimensionViewer = await viewerModule.createPanelViewer({ appendChild() {} }, [box, part("other", false)], "model", "revision");
	dimensionViewer.apply({ ...settings, doubleFace: false, dimensions: true });
	assert.equal(measured(scene).length, 3, "overall size is drawn when nothing is selected");
	dimensionViewer.setSelected(["box"]);
	assert.deepEqual(measured(scene.children.filter((child) => child.isGroup)[0]), [1681, 1151, 19]);
	dimensionViewer.apply({ ...settings, doubleFace: false, dimensions: false });
	assert.ok(!scene.children.filter((child) => child.isGroup)[0].children.some((child) => child.isGroup), "lines are removed when turned off");
	dimensionViewer.dispose();
	console.log("Double HPL highlighting passed");
})().catch((error) => { console.error(error); process.exitCode = 1; });
