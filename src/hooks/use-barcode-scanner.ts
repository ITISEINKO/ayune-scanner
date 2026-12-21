"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const beep = () => {
	const AudioContextClass =
		window.AudioContext ||
		(window as Window & { webkitAudioContext?: typeof AudioContext })
			.webkitAudioContext;
	if (!AudioContextClass) return;
	const context = new AudioContextClass();
	const oscillator = context.createOscillator();
	oscillator.frequency.value = 880;
	oscillator.connect(context.destination);
	oscillator.start();
	oscillator.stop(context.currentTime + 0.08);
	oscillator.addEventListener("ended", () => context.close());
};

type CameraCapabilities = MediaTrackCapabilities & { focusMode?: string[] };

const applyCamera = (track: MediaStreamTrack | undefined, constraint: object) =>
	track?.applyConstraints({
		advanced: [constraint],
	} as MediaTrackConstraints) ?? Promise.resolve();

const focusContinuous = async (track: MediaStreamTrack | undefined) => {
	const caps = track?.getCapabilities?.() as CameraCapabilities | undefined;
	if (caps?.focusMode?.includes("continuous"))
		await applyCamera(track, { focusMode: "continuous" }).catch(() => {});
};

export function useBarcodeScanner(
	elementId: string,
	onDetected: (value: string) => void,
) {
	const stream = useRef<MediaStream | null>(null);
	const video = useRef<HTMLVideoElement | null>(null);
	const timer = useRef<number | null>(null);
	// Bumped by stop() so an in-flight start() knows it was cancelled.
	const session = useRef(0);
	const busy = useRef(false);
	const onDetectedRef = useRef(onDetected);
	const [isScanning, setIsScanning] = useState(false);
	const [torchOn, setTorchOn] = useState(false);
	const [error, setError] = useState<string | null>(null);
	onDetectedRef.current = onDetected;

	const stop = useCallback(async () => {
		session.current++;
		busy.current = false;
		if (timer.current) clearTimeout(timer.current);
		timer.current = null;
		stream.current?.getTracks().forEach((track) => track.stop());
		stream.current = null;
		video.current?.remove();
		video.current = null;
		setIsScanning(false);
		setTorchOn(false);
	}, []);

	const start = useCallback(async () => {
		if (busy.current) return;
		if (!navigator.mediaDevices?.getUserMedia) {
			setError("Camera is not available in this browser.");
			return;
		}
		busy.current = true;
		const id = session.current;
		setError(null);
		try {
			// Keeps the native detector (Android Chrome); adds zxing-cpp WASM elsewhere (iOS).
			await import("barcode-detector/polyfill");
			const detector = new BarcodeDetector();
			const media = await navigator.mediaDevices.getUserMedia({
				audio: false,
				video: {
					facingMode: { ideal: "environment" },
					width: { ideal: 1920 },
					height: { ideal: 1080 },
				},
			});
			if (session.current !== id) {
				media.getTracks().forEach((track) => track.stop());
				return;
			}
			stream.current = media;
			const el = document.createElement("video");
			el.muted = true;
			el.playsInline = true;
			el.setAttribute("playsinline", "");
			el.srcObject = media;
			document.getElementById(elementId)?.append(el);
			video.current = el;
			await el.play();
			if (session.current !== id) return;
			setIsScanning(true);
			void focusContinuous(media.getVideoTracks()[0]);

			const scan = async () => {
				if (video.current !== el) return;
				try {
					const codes = await detector.detect(el);
					// Several labels in frame: take the one nearest the centre guide.
					const cx = el.videoWidth / 2;
					const cy = el.videoHeight / 2;
					const distance = ({ boundingBox: b }: DetectedBarcode) =>
						Math.hypot(b.x + b.width / 2 - cx, b.y + b.height / 2 - cy);
					const code = codes
						.filter((item) => item.rawValue)
						.sort((a, b) => distance(a) - distance(b))[0];
					if (code && video.current === el) {
						beep();
						navigator.vibrate?.(100);
						await stop();
						onDetectedRef.current(code.rawValue);
						return;
					}
				} catch {}
				if (video.current === el) timer.current = window.setTimeout(scan, 100);
			};
			void scan();
		} catch {
			if (session.current !== id) return;
			await stop();
			setError(
				"Camera could not be opened. Allow camera access and try again.",
			);
		}
	}, [elementId, stop]);

	const toggleTorch = useCallback(async () => {
		const track = stream.current?.getVideoTracks()[0];
		if (!track) return;
		try {
			await applyCamera(track, { torch: !torchOn });
			setTorchOn((value) => !value);
		} catch {
			setError("This camera does not support its torch.");
		}
	}, [torchOn]);

	// Re-asserting continuous AF nudges it to refocus; single-shot can lock focus on some Androids.
	const refocus = useCallback(
		() => focusContinuous(stream.current?.getVideoTracks()[0]),
		[],
	);

	useEffect(
		() => () => {
			void stop();
		},
		[stop],
	);
	return { start, stop, toggleTorch, refocus, isScanning, torchOn, error };
}
