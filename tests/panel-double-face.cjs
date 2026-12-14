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
runInNewContext(source, { exports: viewerModule, require: (name) => name === "three" ? { ...THREE, WebGLRenderer: Renderer } : { OrbitControls: Controls }, window: { devicePixelRatio: 1, innerWidth: 400 }, ResizeObserver: class { observe() {} disconnect() {} }, cancelAnimationFrame() {} });
const part = (id, doubleFace) => ({ id, doubleFace, hplFrontNormal: [0, 0, 1], number: "", position: [0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 1, 10, 0, 1, 0, 10, 1], index: [0, 1, 2, 3, 5, 4], isDoor: false, doorOpenType: null, hinges: [] });
(async () => {
	const viewer = await viewerModule.createPanelViewer({ appendChild() {} }, [part("double", true), part("single", false), part("unknown", undefined), { ...part("missing-direction", true), hplFrontNormal: undefined }], "model", "revision");
	const groups = scene.children.filter((child) => child.isGroup);
	const original = groups.map((group) => group.children[0].material);
	const settings = { hideDoors: false, xray: false, numbers: false, explode: 0, doubleFace: true };
	viewer.apply(settings);
	assert.equal(groups[0].children[0].material[1].color.getHex(), 0x0755cf);
	assert.equal(groups[0].children[0].material[2].color.getHex(), 0xe3d900);
	assert.deepEqual(groups[0].children[0].geometry.groups.map((group) => group.materialIndex), [1, 2]);
	assert.equal(groups[1].children[0].material, original[1]);
	assert.equal(groups[2].children[0].material, original[2]);
	assert.equal(groups[3].children[0].material, original[3]);
	viewer.apply({ ...settings, doubleFace: false });
	assert.equal(groups[0].children[0].material, original[0]);
	viewer.dispose();
	console.log("Double HPL highlighting passed");
})().catch((error) => { console.error(error); process.exitCode = 1; });
