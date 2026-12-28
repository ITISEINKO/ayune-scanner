import { TRIAL_MODEL_FORMAT, type PublicRoomGeometry } from "@/types/publicModel";
export async function createPanelViewer(
	target: HTMLDivElement,
	parts: PublicRoomGeometry,
	modelId: string,
	trialRevision: string,
	locationViewer = false,
	onSelect?: (id: string, number: string, multi: boolean) => void,
	onContextMenu?: (id: string, number: string) => void,
) {
	const [THREE, { OrbitControls }] = await Promise.all([
		import("three"),
		import("three/examples/jsm/controls/OrbitControls.js"),
	]);
	let disposed = false,
		doorProgress = 0,
		frame = 0;
	let settings = { hideDoors: false, xray: false, numbers: false, explode: 0, doubleFace: false, dimensions: false };
	const box = new THREE.Box3();
	for (const part of parts)
		for (let i = 0; i < part.position.length; i += 3)
			box.expandByPoint(
				new THREE.Vector3(
					part.position[i],
					part.position[i + 1],
					part.position[i + 2],
				),
			);
	const center = box.getCenter(new THREE.Vector3()),
		size = box.getSize(new THREE.Vector3());
	const extent = Math.max(size.x, size.y, size.z, 1);
	const scene = new THREE.Scene();
	scene.background = new THREE.Color(0xf5f5f4);
	const materials = new Map<
		string,
		InstanceType<typeof THREE.MeshLambertMaterial>
	>();
	const textures = new Map<string, InstanceType<typeof THREE.Texture>>();
	const hingeMaterial = new THREE.MeshLambertMaterial({
		color: 0x737b85,
		side: THREE.DoubleSide,
	});
	const outlineMaterial = new THREE.LineBasicMaterial({
		color: 0x403b35,
		transparent: true,
		opacity: 0.55,
	});
	const selectedOutlineMaterial = new THREE.LineBasicMaterial({
		color: 0xb6ff00,
		depthTest: false,
	});
	const doubleFaceMaterial = new THREE.MeshLambertMaterial({ color: 0x0755cf, side: THREE.DoubleSide });
	const dimensionMaterial = new THREE.LineBasicMaterial({ color: 0xdc2626, depthTest: false });
	const secondFaceMaterial = new THREE.MeshLambertMaterial({ color: 0xe3d900, side: THREE.DoubleSide });
	const eitherFaceMaterial = new THREE.MeshLambertMaterial({ color: 0x808080, side: THREE.DoubleSide });
	scene.add(new THREE.AmbientLight(0xffffff, 1.7));
	const geometries: InstanceType<typeof THREE.BufferGeometry>[] = [];
	const sprites: InstanceType<typeof THREE.Sprite>[] = [];
	const minifixGeometry = parts.some((part) => part.minifix?.length)
		? new THREE.CircleGeometry(1, 12)
		: null;
	const minifixMaterial = minifixGeometry
		? new THREE.MeshBasicMaterial({ color: 0x59616b, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
		: null;
	const panels = parts.map((part) => {
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute(
			"position",
			new THREE.Float32BufferAttribute(part.position, 3),
		);
		geometry.setIndex(part.index);
		if (part.doubleFace && part.hplFrontNormal?.length === 3 && part.hplFrontNormal.every(Number.isFinite)) {
			const front = new THREE.Vector3().fromArray(part.hplFrontNormal).normalize();
			const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
			const origin = new THREE.Vector3().fromArray(part.position, part.index[0] * 3);
			const dots: number[] = [];
			let volume = 0;
			for (let i = 0; i + 2 < part.index.length; i += 3) {
				a.fromArray(part.position, part.index[i] * 3);
				b.fromArray(part.position, part.index[i + 1] * 3);
				c.fromArray(part.position, part.index[i + 2] * 3);
				const normal = b.sub(a).cross(c.sub(a));
				volume += a.sub(origin).dot(normal);
				dots.push(normal.normalize().dot(front));
			}
			// Mirrored LBY panels have inside-out triangles (negative volume), so their normals point inward.
			dots.forEach((dot, i) => geometry.addGroup(i * 3, 3, (volume < 0 ? -dot : dot) > 0.95 ? 1 : 2));
		} else if (part.doubleFace && part.hplFrontNormal?.length === 0) geometry.addGroup(0, part.index.length, 3);
		if (part.uv?.length === (part.position.length / 3) * 2)
			geometry.setAttribute("uv", new THREE.Float32BufferAttribute(part.uv, 2));
		geometry.computeVertexNormals();
		geometry.computeBoundingBox();
		const bounds = geometry.boundingBox!,
			middle = bounds.getCenter(new THREE.Vector3());
		const pivot = part.doorMotion
			? new THREE.Vector3().fromArray(part.doorMotion.pivot)
			: middle.clone();
		geometry.translate(-pivot.x, -pivot.y, -pivot.z);
		geometries.push(geometry);
		const group = new THREE.Group();
		group.position.copy(pivot).sub(center);
		const axis = part.doorMotion
			? new THREE.Vector3().fromArray(part.doorMotion.axis)
			: null;
		const missingHinge = Boolean(part.doorOpenType && part.hingeCount === 0);
		const materialKey = missingHinge
			? "missing-hinge"
			: `${part.texture || ""}:${part.color ?? ""}`;
		let material = materials.get(materialKey);
		if (!material) {
			material = new THREE.MeshLambertMaterial({
				color: missingHinge ? 0xf59e0b : (part.color ?? 0xd4c3a5),
				side: THREE.DoubleSide,
			});
			materials.set(materialKey, material);
		}
		const mesh = new THREE.Mesh<typeof geometry, typeof material | (typeof material)[]>(geometry, material);
		group.add(mesh);
		const edges = new THREE.EdgesGeometry(geometry, 20);
		geometries.push(edges);
		group.add(new THREE.LineSegments(edges, outlineMaterial));
		const selectedOutline = new THREE.LineSegments(edges, selectedOutlineMaterial);
		selectedOutline.visible = false;
		selectedOutline.renderOrder = 2;
		group.add(selectedOutline);
		scene.add(group);
		for (const hinge of [...(part.hinges ?? []), ...(part.drawerRails ?? [])]) {
			const hingeGeometry = new THREE.BufferGeometry();
			hingeGeometry.setAttribute(
				"position",
				new THREE.Float32BufferAttribute(hinge.position, 3),
			);
			if (hinge.index.length) hingeGeometry.setIndex(hinge.index);
			hingeGeometry.applyMatrix4(new THREE.Matrix4().fromArray(hinge.matrix));
			hingeGeometry.translate(-pivot.x, -pivot.y, -pivot.z);
			hingeGeometry.computeVertexNormals();
			geometries.push(hingeGeometry);
			const mesh = new THREE.Mesh(hingeGeometry, hingeMaterial);
			group.add(mesh);
		}
		let minifixMarkers: InstanceType<typeof THREE.InstancedMesh> | null = null;
		if (minifixGeometry && minifixMaterial && part.minifix?.length) {
			// One batch per panel so the markers inherit hide, explode, and animation.
			const batch = new THREE.InstancedMesh(minifixGeometry, minifixMaterial, part.minifix.length);
			const marker = new THREE.Object3D();
			const outward = new THREE.Vector3();
			const front = new THREE.Vector3(0, 0, 1);
			part.minifix.forEach(([x, y, z, dx, dy, dz, radius], index) => {
				outward.set(-dx, -dy, -dz).normalize();
				marker.position.set(x, y, z).sub(pivot).addScaledVector(outward, 0.35);
				marker.quaternion.setFromUnitVectors(front, outward);
				marker.scale.set(radius, radius, 1);
				marker.updateMatrix();
				batch.setMatrixAt(index, marker.matrix);
			});
			batch.visible = false;
			group.add(batch);
			minifixMarkers = batch;
		}
		let label: InstanceType<typeof THREE.Sprite> | null = null;
		if (part.number) {
			const canvas = document.createElement("canvas");
			canvas.width = 128;
			canvas.height = 128;
			const context = canvas.getContext("2d");
			if (context) {
				context.fillStyle = "#B6FF00";
				context.textAlign = "center";
				context.textBaseline = "middle";
				context.font = "bold 80px sans-serif";
				context.fillText(part.number, 64, 64, 100);
				const texture = new THREE.CanvasTexture(canvas);
				texture.colorSpace = THREE.SRGBColorSpace;
				const spriteMaterial = new THREE.SpriteMaterial({
					map: texture,
					depthTest: false,
					depthWrite: false,
				});
				label = new THREE.Sprite(spriteMaterial);
				label.position.copy(middle).sub(pivot);
				label.scale.setScalar(extent * 0.035);
				label.renderOrder = 2;
				group.add(label);
				sprites.push(label);
			}
		}
		return {
			part,
			group,
			mesh,
			material,
			selectedOutline,
			edges,
			pivot: pivot.sub(center),
			middle: middle.sub(center),
			axis,
			drawerOffset: part.drawerOffset
				? new THREE.Vector3().fromArray(part.drawerOffset)
				: null,
			label,
			minifixMarkers,
		};
	});
	const light = new THREE.DirectionalLight(0xffffff, 2);
	light.position.set(1, -1, 2);
	scene.add(light);
	const camera = new THREE.PerspectiveCamera(45, 1, extent / 100, extent * 100);
	camera.up.set(0, 0, 1);
	camera.position.set(extent * 1.5, -extent * 1.5, extent);
	const renderer = new THREE.WebGLRenderer({ antialias: true });
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
	target.appendChild(renderer.domElement);
	const controls = new OrbitControls(camera, renderer.domElement);
	const initialCameraPosition = camera.position.clone();
	const initialCameraTarget = controls.target.clone();
	const raycaster = new THREE.Raycaster();
	const hiddenPanelIds = new Set<string>();
	let pointerStart: { x: number; y: number; id: number } | null = null;
	const pointerDown = (event: PointerEvent) => {
		if (event.isPrimary && event.button === 0) pointerStart = { x: event.clientX, y: event.clientY, id: event.pointerId };
	};
	const panelAt = (x: number, y: number) => {
		const rect = renderer.domElement.getBoundingClientRect();
		if (!rect.width || !rect.height) return;
		scene.updateMatrixWorld(true);
		raycaster.setFromCamera(new THREE.Vector2((x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2), camera);
		const hit = raycaster.intersectObjects(panels.filter((panel) => panel.group.visible).map((panel) => panel.mesh))[0];
		return panels.find((item) => item.mesh === hit?.object);
	};
	const pointerUp = (event: PointerEvent) => {
		const start = pointerStart;
		pointerStart = null;
		if (!onSelect || !start || start.id !== event.pointerId || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) return;
		const panel = panelAt(event.clientX, event.clientY);
		if (panel?.part.id) onSelect(panel.part.id, panel.part.number, event.ctrlKey || event.metaKey);
	};
	const contextMenu = (event: MouseEvent) => {
		if (!onContextMenu) return;
		const panel = panelAt(event.clientX, event.clientY);
		if (panel?.part.id) onContextMenu(panel.part.id, panel.part.number);
	};
	const pointerCancel = () => { pointerStart = null; };
	if (onSelect) {
		renderer.domElement.addEventListener("pointerdown", pointerDown);
		renderer.domElement.addEventListener("pointerup", pointerUp);
		renderer.domElement.addEventListener("pointercancel", pointerCancel);
	}
	if (onContextMenu) renderer.domElement.addEventListener("contextmenu", contextMenu);
	const render = () => {
		if (settings.numbers) {
			scene.updateMatrixWorld(true);
			const visibleMeshes = panels
				.filter((panel) => panel.group.visible)
				.map((panel) => panel.mesh);
			for (const panel of panels) {
				if (!panel.label || !panel.group.visible) continue;
				const center = panel.group.localToWorld(
					panel.middle.clone().sub(panel.pivot),
				);
				raycaster.set(camera.position, center.sub(camera.position).normalize());
				// shortcut: one ray per label scans visible panels; use a spatial index if large models make orbiting slow.
				const hit = raycaster.intersectObjects(visibleMeshes)[0];
				panel.label.visible = hit?.object === panel.mesh;
				if (panel.label.visible && hit)
					panel.label.position.copy(panel.group.worldToLocal(hit.point));
			}
		}
		renderer.render(scene, camera);
	};
	const textureLoads = [
		...new Set(
			parts
				.map((part) => part.texture)
				.filter((id): id is string => Boolean(id)),
		),
	].map(
		(id) =>
			new Promise<void>((resolve) => {
				const texture = new THREE.TextureLoader().load(
					`${locationViewer ? "/api/panel/trial-model" : "/api/admin/trial-3d-import"}?${new URLSearchParams({ id: modelId, revision: trialRevision, texture: id, v: TRIAL_MODEL_FORMAT })}`,
					(loaded) => {
						if (!disposed) {
							loaded.colorSpace = THREE.SRGBColorSpace;
							loaded.wrapS = loaded.wrapT = THREE.RepeatWrapping;
							loaded.repeat.set(2, 2);
							for (const [key, material] of materials)
								if (key.startsWith(`${id}:`)) {
									material.map = loaded;
									material.color.set(0xffffff);
									material.needsUpdate = true;
								}
						} else loaded.dispose();
						resolve();
					},
					undefined,
					() => resolve(),
				);
				textures.set(id, texture);
			}),
	);
	const update = () => {
		const s = settings;
		renderer.domElement.dataset.doorProgress = String(
			Math.round(doorProgress * 100),
		);
		for (const material of [...materials.values(), doubleFaceMaterial, secondFaceMaterial, eitherFaceMaterial]) {
			const transparent = s.xray;
			if (material.transparent !== transparent) {
				material.transparent = transparent;
				material.needsUpdate = true;
			}
			material.opacity = transparent ? 0.28 : 1;
			material.depthWrite = !transparent;
		}
		const fadeHardware = s.xray;
		if (hingeMaterial.transparent !== fadeHardware) {
			hingeMaterial.transparent = fadeHardware;
			hingeMaterial.needsUpdate = true;
		}
		hingeMaterial.opacity = fadeHardware ? 0.28 : 1;
		hingeMaterial.depthWrite = !fadeHardware;
		for (const panel of panels) {
			const highlight = s.doubleFace && panel.part.doubleFace === true && panel.mesh.geometry.groups.length > 0;
			panel.mesh.material = highlight ? [panel.material, doubleFaceMaterial, secondFaceMaterial, eitherFaceMaterial] : panel.material;
			panel.group.visible =
				!(s.hideDoors && panel.part.isDoor) &&
				!(panel.part.id && hiddenPanelIds.has(panel.part.id));
			panel.group.position
				.copy(panel.pivot)
				.addScaledVector(panel.middle, (s.explode / 100) * 0.6);
			if (panel.drawerOffset)
				panel.group.position.addScaledVector(panel.drawerOffset, doorProgress);
			panel.group.rotation.set(0, 0, 0);
			const opening = panel.part.doorOpenType;
			if (opening && panel.axis && !panel.part.drawerOffset) {
				const angle =
					(((opening === "left" || opening === "up" ? -1 : 1) * Math.PI) / 2) *
					doorProgress;
				panel.group.quaternion.setFromAxisAngle(panel.axis, angle);
			}
			if (panel.label) panel.label.visible = s.numbers && panel.group.visible;
			if (panel.minifixMarkers) panel.minifixMarkers.visible = s.numbers;
		}
		renderer.render(scene, camera);
	};
	const scaleLabels = () => {
		const scale =
			extent *
			(window.innerWidth < 640 ? 0.02 : 0.035) *
			Math.max(1, camera.position.distanceTo(controls.target) / extent);
		sprites.forEach((sprite) => sprite.scale.setScalar(scale));
		// Fixed 18px-high labels at any zoom: unattenuated sprites are sized relative to the viewport height.
		const height = (18 / (target.clientHeight || 1)) * 2 * Math.tan((camera.fov * Math.PI) / 360);
		dimensionSprites.forEach((sprite) =>
			sprite.scale.set(height * sprite.userData.aspect, height, 1),
		);
	};
	const dimensionGroups: InstanceType<typeof THREE.Group>[] = [];
	const dimensionSprites: InstanceType<typeof THREE.Sprite>[] = [];
	let dimensionKey = "";
	const clearDimensions = () => {
		for (const group of dimensionGroups.splice(0)) {
			group.removeFromParent();
			(group.children[0] as InstanceType<typeof THREE.LineSegments>).geometry.dispose();
		}
		for (const sprite of dimensionSprites.splice(0)) {
			sprite.material.map?.dispose();
			sprite.material.dispose();
		}
	};
	// Draws one measured line per axis from a box corner, labelled with its length in model units (mm).
	const addDimensions = (
		parent: InstanceType<typeof THREE.Object3D>,
		origin: InstanceType<typeof THREE.Vector3>,
		axes: InstanceType<typeof THREE.Vector3>[],
	) => {
		const group = new THREE.Group();
		const points: InstanceType<typeof THREE.Vector3>[] = [];
		const lines = new THREE.LineSegments(new THREE.BufferGeometry(), dimensionMaterial);
		lines.renderOrder = 3;
		group.add(lines);
		for (const axis of axes) {
			const length = Math.round(axis.length() * 10) / 10;
			if (!length) continue;
			points.push(origin, origin.clone().add(axis));
			const canvas = document.createElement("canvas");
			const context = canvas.getContext("2d");
			if (!context) continue;
			context.font = "bold 44px sans-serif";
			canvas.width = Math.ceil(context.measureText(String(length)).width) + 24;
			canvas.height = 64;
			context.fillStyle = "#ffffff";
			context.fillRect(0, 0, canvas.width, 64);
			context.fillStyle = "#b91c1c";
			context.font = "bold 44px sans-serif";
			context.textAlign = "center";
			context.textBaseline = "middle";
			context.fillText(String(length), canvas.width / 2, 34);
			const texture = new THREE.CanvasTexture(canvas);
			texture.colorSpace = THREE.SRGBColorSpace;
			const sprite = new THREE.Sprite(
				new THREE.SpriteMaterial({ map: texture, depthTest: false, depthWrite: false, sizeAttenuation: false }),
			);
			sprite.userData.aspect = canvas.width / 64;
			sprite.position.copy(origin).addScaledVector(axis, 0.5);
			sprite.renderOrder = 4;
			group.add(sprite);
			dimensionSprites.push(sprite);
		}
		lines.geometry.setFromPoints(points);
		parent.add(group);
		dimensionGroups.push(group);
	};
	// Panel box in the panel's own orientation: thickness = normal of the largest face, length = longest outline edge on that face.
	const panelBox = (panel: (typeof panels)[number]) => {
		const position = panel.mesh.geometry.getAttribute("position");
		const index = panel.mesh.geometry.index;
		const outline = panel.edges.getAttribute("position");
		const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
		const normal = new THREE.Vector3(), length = new THREE.Vector3();
		let best = 0;
		for (let i = 0; index && i + 2 < index.count; i += 3) {
			a.fromBufferAttribute(position, index.getX(i));
			b.fromBufferAttribute(position, index.getX(i + 1)).sub(a);
			c.fromBufferAttribute(position, index.getX(i + 2)).sub(a);
			const area = b.cross(c).lengthSq();
			if (area > best) { best = area; normal.copy(b); }
		}
		if (!best) return null;
		normal.normalize();
		best = 0;
		for (let i = 0; i + 1 < outline.count; i += 2) {
			a.fromBufferAttribute(outline, i);
			b.fromBufferAttribute(outline, i + 1).sub(a);
			const size = b.lengthSq();
			if (size > best && Math.abs(b.dot(normal)) < Math.sqrt(size) * 0.1) { best = size; length.copy(b); }
		}
		if (!best) return null;
		length.addScaledVector(normal, -length.dot(normal)).normalize();
		const axes = [length, normal.clone().cross(length), normal];
		const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
		for (let i = 0; i < position.count; i++) {
			a.fromBufferAttribute(position, i);
			axes.forEach((axis, k) => {
				const value = a.dot(axis);
				min[k] = Math.min(min[k], value);
				max[k] = Math.max(max[k], value);
			});
		}
		const origin = new THREE.Vector3();
		axes.forEach((axis, k) => origin.addScaledVector(axis, min[k]));
		return { origin, axes: axes.map((axis, k) => axis.clone().multiplyScalar(max[k] - min[k])) };
	};
	const refreshDimensions = () => {
		const selected = settings.dimensions
			? panels.filter((panel) => panel.selectedOutline.visible && panel.group.visible)
			: [];
		const key = `${settings.dimensions}:${settings.explode > 0}:${selected.map((panel) => panels.indexOf(panel))}`;
		if (key === dimensionKey) return;
		dimensionKey = key;
		clearDimensions();
		if (!settings.dimensions) return;
		for (const panel of selected) {
			const box = panelBox(panel);
			if (box) addDimensions(panel.group, box.origin, box.axes);
		}
		// Overall size is only true while the model is not exploded.
		if (!selected.length && !settings.explode)
			addDimensions(scene, box.min.clone().sub(center), [
				new THREE.Vector3(size.x, 0, 0),
				new THREE.Vector3(0, size.y, 0),
				new THREE.Vector3(0, 0, size.z),
			]);
		scaleLabels();
	};
	controls.addEventListener("change", () => {
		scaleLabels();
		renderer.render(scene, camera);
	});
	controls.addEventListener("end", render);
	const resize = new ResizeObserver(() => {
		const { clientWidth, clientHeight } = target;
		if (!clientWidth || !clientHeight) return;
		scaleLabels();
		camera.aspect = clientWidth / clientHeight;
		camera.updateProjectionMatrix();
		renderer.setSize(clientWidth, clientHeight);
		render();
	});
	resize.observe(target);
	controls.update();
	update();
	const dispose = () => {
		disposed = true;
		renderer.domElement.removeEventListener("pointerdown", pointerDown);
		renderer.domElement.removeEventListener("pointerup", pointerUp);
		renderer.domElement.removeEventListener("pointercancel", pointerCancel);
		renderer.domElement.removeEventListener("contextmenu", contextMenu);
		cancelAnimationFrame(frame);
		resize.disconnect();
		controls.dispose();
		geometries.forEach((geometry) => geometry.dispose());
		panels.forEach(({ minifixMarkers }) => minifixMarkers?.dispose());
		minifixGeometry?.dispose();
		minifixMaterial?.dispose();
		sprites.forEach((sprite) => {
			sprite.material.map?.dispose();
			sprite.material.dispose();
		});
		materials.forEach((material) => material.dispose());
		doubleFaceMaterial.dispose();
		secondFaceMaterial.dispose();
		eitherFaceMaterial.dispose();
		clearDimensions();
		dimensionMaterial.dispose();
		textures.forEach((texture) => texture.dispose());
		hingeMaterial.dispose();
		outlineMaterial.dispose();
		selectedOutlineMaterial.dispose();
		renderer.dispose();
		renderer.domElement.remove();
	};
	return {
		ready: Promise.all(textureLoads),
		apply(next: typeof settings) {
			settings = next;
			update();
			refreshDimensions();
			render();
		},
		resetView() {
			camera.position.copy(initialCameraPosition);
			controls.target.copy(initialCameraTarget);
			controls.update();
			render();
		},
		// Length, width, thickness measured from the mesh, for models imported before sizes were stored.
		measure(id: string) {
			const panel = panels.find((item) => item.part.id === id);
			return (panel && panelBox(panel)?.axes.map((axis) => Math.round(axis.length() * 10) / 10)) || null;
		},
		setHidden(ids: string[]) {
			hiddenPanelIds.clear();
			ids.forEach((id) => hiddenPanelIds.add(id));
			update();
			refreshDimensions();
			render();
		},
		setSelected(ids: string[] = [], pinnedId?: string) {
			const selectedIds = new Set(ids);
			for (const panel of panels) {
				panel.selectedOutline.visible = Boolean(
					panel.part.id &&
					(selectedIds.has(panel.part.id) || panel.part.id === pinnedId),
				);
				panel.selectedOutline.material = selectedOutlineMaterial;
			}
			update();
			refreshDimensions();
			render();
		},
		setDoorsOpen(open: boolean) {
			cancelAnimationFrame(frame);
			const target = open ? 1 : 0,
				from = doorProgress;
			if (from === target) return;
			if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
				doorProgress = target;
				update();
				render();
				return;
			}
			const started = performance.now();
			const step = (now: number) => {
				const elapsed = Math.min(1, (now - started) / 450),
					eased = elapsed * elapsed * (3 - 2 * elapsed);
				doorProgress = from + (target - from) * eased;
				update();
				if (elapsed < 1) frame = requestAnimationFrame(step);
				else render();
			};
			frame = requestAnimationFrame(step);
		},
		dispose,
	};
}
