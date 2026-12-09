<!-- Main map page — orchestrates Mapbox map, shareable URL state, visual search/tag filters, lightbox, admin moderation, and mural submissions -->
<script>
	import { onMount } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { PUBLIC_MAPBOX_TOKEN, PUBLIC_CLOUDINARY_CLOUD_NAME, PUBLIC_CLOUDINARY_UPLOAD_PRESET } from '$env/static/public';
	import mapboxgl from 'mapbox-gl';
	import 'mapbox-gl/dist/mapbox-gl.css';
	import { nextFlagCount } from '$lib/flagging.js';
	import { reverseGeocode } from '$lib/geocoding.js';
	import { createMuralMarkerManager } from '$lib/map-markers.js';
	import { buildMapUrl, buildShareMetadata } from '$lib/url-state.js';
	import { resolveUserOrientation, shouldAutoLocateOnLoad } from '$lib/user-location.js';
	import AdminLoginModal from '$lib/AdminLoginModal.svelte';
	import MapControls from '$lib/MapControls.svelte';
	import MuralLightbox from '$lib/MuralLightbox.svelte';
	import PendingPanel from '$lib/PendingPanel.svelte';
	import SubmitPanel from '$lib/SubmitPanel.svelte';

	let { data } = $props();

	let mapContainer;
	let map;
	let markerManager;
	let missingOnly = $state(false);
	let urlSyncReady = $state(false);
	let userInteractedWithMap = false;
	let autoLocateAbortController = null;
	let userLocationMarker = null;

	// Visual search, style tag, and neighborhood filter state (hydrated from URL query params in onMount)
	let availableTags = $state([]);
	let selectedTag = $state('');
	let areas = $state([]);
	let selectedArea = $state('');
	let showBoundaries = $state(false);
	let boundariesLoaded = false;
	let searchInput = $state('');
	let activeSearchQuery = $state('');
	let searching = $state(false);
	let searchError = $state('');

	// Lightbox state
	let currentMurals = $state([]);
	let lightboxIndex = $state(-1);
	let lightbox = $derived(lightboxIndex >= 0 ? currentMurals[lightboxIndex] : null);
	let shareMeta = $derived(
		buildShareMetadata(lightbox ?? (!urlSyncReady ? data?.initialMural : null), data?.origin || '')
	);

	// Edit state
	let editing = $state(false);
	let editName = $state('');
	let editAddress = $state('');
	let editArtist = $state('');
	let editNeighborhood = $state('');
	let editStatus = $state('');
	let saving = $state(false);

	// Pin-drop / submit state
	let pinDropMode = $state(false);
	let pinLocation = $state(null);
	let tempMarker = $state(null);
	let submitPanel = $state(false);
	let uploadedImageUrl = $state('');
	let uploadPreview = $state('');
	let uploading = $state(false);
	let submitting = $state(false);
	let submitError = $state('');
	let submitAddress = $state('');
	let submitNeighborhood = $state('');
	let submitArtist = $state('');
	let locationFromExif = $state(false);
	let geocodingLoading = $state(false);
	let addressEditedByUser = false;
	let neighborhoodEditedByUser = false;
	let geocodeAbortController = null;
	let screening = $state(null);
	let screeningLoading = $state(false);
	let uploadError = $state('');
	let submitSuccess = $state(false);

	// Admin state
	let isLoggedIn = $state(false);
	let showLoginPrompt = $state(false);
	let viewingPending = $state(false);
	let pendingMurals = $state([]);

	// Mobile detection
	let isMobile = $state(typeof window !== 'undefined' && window.innerWidth < 768);

	const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
	const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
	const DETROIT_CENTER = [-83.09, 42.35];
	const DEFAULT_ZOOM = 12;

	// Keep browser URL synced with active mural, style tag, neighborhood, and visual search query
	$effect(() => {
		if (!urlSyncReady || typeof window === 'undefined') return;
		const nextUrl = buildMapUrl(window.location.href, {
			muralId: lightbox?.id ?? null,
			tag: selectedTag,
			neighborhood: selectedArea,
			q: activeSearchQuery
		});
		const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
		if (nextUrl !== currentUrl) {
			replaceState(nextUrl, {});
		}
	});

	onMount(() => {
		mapboxgl.accessToken = PUBLIC_MAPBOX_TOKEN;

		const initialMural = data?.initialMural ?? null;
		const hasInitialCoords =
			initialMural && Number.isFinite(initialMural.lng) && Number.isFinite(initialMural.lat);

		if (initialMural) {
			currentMurals = [initialMural];
			lightboxIndex = 0;
		}
		if (data?.initialTag) {
			selectedTag = data.initialTag;
		}
		if (data?.initialNeighborhood) {
			selectedArea = data.initialNeighborhood;
		}
		if (data?.initialQuery) {
			searchInput = data.initialQuery;
			activeSearchQuery = data.initialQuery;
		}
		urlSyncReady = true;

		map = new mapboxgl.Map({
			container: mapContainer,
			style: 'mapbox://styles/mapbox/streets-v12',
			center: hasInitialCoords ? [initialMural.lng, initialMural.lat] : DETROIT_CENTER,
			zoom: hasInitialCoords ? 15 : DEFAULT_ZOOM
		});

		map.addControl(new mapboxgl.NavigationControl(), 'top-right');
		const geolocateControl = new mapboxgl.GeolocateControl({
			positionOptions: { enableHighAccuracy: true },
			trackUserLocation: true,
			showUserHeading: true
		});
		geolocateControl.on('geolocate', removeUserLocationMarker);
		map.addControl(geolocateControl, 'top-right');

		markerManager = createMuralMarkerManager({
			map,
			getIsMobile: () => isMobile,
			getMissingOnly: () => missingOnly,
			getPinDropMode: () => pinDropMode,
			onSelectMural: (id) => {
				const idx = currentMurals.findIndex((m) => m.id === id);
				if (idx >= 0) lightboxIndex = idx;
			},
			onBrokenImage: (id) => {
				currentMurals = currentMurals.filter((m) => m.id !== id);
			}
		});

		const onResize = debounce(() => {
			isMobile = window.innerWidth < 768;
		}, 200);
		window.addEventListener('resize', onResize);

		map.on('load', () => {
			markerManager.setupSource();
			if (data?.initialQuery) {
				runVisualSearch();
			} else if (data?.initialNeighborhood) {
				fetchMuralsByNeighborhood(data.initialNeighborhood, { fit: !initialMural });
			} else {
				fetchMurals();
			}
			fetchAreas();
			fetchTags();
			checkAuth();
			if (
				shouldAutoLocateOnLoad({
					initialMural,
					initialNeighborhood: data?.initialNeighborhood,
					initialQuery: data?.initialQuery
				})
			) {
				autoOrientToUser();
			}
		});

		map.on('movestart', (e) => {
			if (e?.originalEvent) userInteractedWithMap = true;
		});

		map.on(
			'moveend',
			debounce(() => {
				if (activeSearchQuery || selectedArea) {
					markerManager.render();
					return;
				}
				fetchMurals();
				markerManager.render();
			}, 300)
		);

		// Pin-drop click handler
		map.on('click', (e) => {
			if (!pinDropMode) return;

			pinLocation = { lng: e.lngLat.lng, lat: e.lngLat.lat };
			locationFromExif = false;
			placeTempMarker(pinLocation.lng, pinLocation.lat);
			submitPanel = true;
			lookupPinAddress(pinLocation.lng, pinLocation.lat);

			if (uploadedImageUrl) {
				screenUploadedImage(uploadedImageUrl, pinLocation);
			}
		});

		function onKeydown(e) {
			if (e.key === 'Escape') {
				if (showLoginPrompt) showLoginPrompt = false;
				else if (pinDropMode) cancelPinDrop();
				else if (lightboxIndex >= 0) closeLightbox();
			}
			if (lightboxIndex >= 0) {
				if (e.key === 'ArrowRight') navigateLightbox(1);
				if (e.key === 'ArrowLeft') navigateLightbox(-1);
			}
		}
		window.addEventListener('keydown', onKeydown);

		return () => {
			window.removeEventListener('keydown', onKeydown);
			window.removeEventListener('resize', onResize);
			autoLocateAbortController?.abort();
			geocodeAbortController?.abort();
			revokeUploadPreview();
			removeUserLocationMarker();
			markerManager.clearAll();
			map.remove();
		};
	});

	function removeUserLocationMarker() {
		if (userLocationMarker) {
			userLocationMarker.remove();
			userLocationMarker = null;
		}
	}

	function placeUserLocationMarker(lng, lat) {
		if (!map) return;
		removeUserLocationMarker();
		const el = document.createElement('div');
		el.className = 'user-location-dot';
		el.setAttribute('aria-label', 'Your location');
		const pulse = document.createElement('span');
		pulse.className = 'user-location-pulse';
		el.appendChild(pulse);
		userLocationMarker = new mapboxgl.Marker({ element: el }).setLngLat([lng, lat]).addTo(map);
	}

	async function autoOrientToUser() {
		if (typeof navigator === 'undefined' || !navigator.geolocation) return;

		autoLocateAbortController?.abort();
		const controller = new AbortController();
		autoLocateAbortController = controller;

		const result = await resolveUserOrientation({
			geolocation: navigator.geolocation,
			fetchImpl: fetch,
			signal: controller.signal,
			isMobile,
			tag: selectedTag
		});

		if (
			!result ||
			controller.signal.aborted ||
			!map ||
			userInteractedWithMap ||
			activeSearchQuery ||
			selectedArea ||
			lightboxIndex >= 0 ||
			pinDropMode ||
			viewingPending
		) {
			return;
		}

		placeUserLocationMarker(result.lng, result.lat);
		map.flyTo({
			center: result.camera.center,
			zoom: result.camera.zoom,
			duration: 900
		});
	}

	function debounce(fn, ms) {
		let timer;
		return (...args) => {
			clearTimeout(timer);
			timer = setTimeout(() => fn(...args), ms);
		};
	}

	function placeTempMarker(lng, lat) {
		if (tempMarker) {
			tempMarker.setLngLat([lng, lat]);
		} else {
			tempMarker = new mapboxgl.Marker({ color: '#3b82f6' }).setLngLat([lng, lat]).addTo(map);
		}
	}

	function updateMapData(murals) {
		const openMural = lightboxIndex >= 0 ? currentMurals[lightboxIndex] : null;
		let nextMurals = Array.isArray(murals) ? murals : [];

		if (openMural) {
			const nextIdx = nextMurals.findIndex((m) => m.id === openMural.id);
			if (nextIdx >= 0) {
				lightboxIndex = nextIdx;
			} else {
				nextMurals = [openMural, ...nextMurals];
				lightboxIndex = 0;
			}
		}

		currentMurals = nextMurals;
		markerManager?.setMurals(nextMurals);
	}

	async function fetchMurals() {
		if (activeSearchQuery || !map) return;
		if (selectedArea) return fetchMuralsByNeighborhood(selectedArea);

		const bounds = map.getBounds();
		const bbox = [
			bounds.getWest(),
			bounds.getSouth(),
			bounds.getEast(),
			bounds.getNorth()
		].join(',');

		try {
			const params = new URLSearchParams({ bbox });
			if (missingOnly) params.set('missingOnly', 'true');
			if (selectedTag) params.set('tag', selectedTag);

			const res = await fetch(`/api/murals?${params.toString()}`);
			const data = await res.json();
			updateMapData(data);
		} catch (err) {
			console.error('Failed to fetch murals:', err);
		}
	}

	async function fetchMuralsByNeighborhood(name, { fit = false } = {}) {
		if (!map) return;
		try {
			const params = new URLSearchParams({ neighborhood: name });
			if (missingOnly) params.set('missingOnly', 'true');
			if (selectedTag) params.set('tag', selectedTag);

			const res = await fetch(`/api/murals?${params.toString()}`);
			const data = await res.json();
			updateMapData(data);

			if (fit && Array.isArray(data)) {
				const validCoords = data.filter((m) => Number.isFinite(m.lng) && Number.isFinite(m.lat));
				if (validCoords.length === 1) {
					map.flyTo({ center: [validCoords[0].lng, validCoords[0].lat], zoom: 15 });
				} else if (validCoords.length > 1) {
					const bounds = new mapboxgl.LngLatBounds();
					for (const m of validCoords) {
						bounds.extend([m.lng, m.lat]);
					}
					map.fitBounds(bounds, { padding: 80, maxZoom: 15, duration: 700 });
				}
			}
		} catch (err) {
			console.error('Failed to fetch murals by neighborhood:', err);
		}
	}

	async function fetchAreas() {
		try {
			const res = await fetch('/api/areas');
			if (res.ok) areas = await res.json();
		} catch (err) {
			console.error('Failed to fetch areas:', err);
		}
	}

	function selectArea(areaName) {
		selectedArea = areaName;
		if (activeSearchQuery) {
			activeSearchQuery = '';
			searchInput = '';
			searchError = '';
		}
		if (selectedArea) {
			fetchMuralsByNeighborhood(selectedArea, { fit: true });
		} else {
			fetchMurals();
		}
	}

	async function toggleBoundaries() {
		showBoundaries = !showBoundaries;
		if (showBoundaries && !boundariesLoaded) {
			try {
				const res = await fetch('/api/neighborhoods');
				if (res.ok) {
					const geojson = await res.json();
					markerManager?.setNeighborhoodBoundaries(geojson);
					boundariesLoaded = true;
				} else {
					showBoundaries = false;
					return;
				}
			} catch (err) {
				console.error('Failed to fetch neighborhood boundaries:', err);
				showBoundaries = false;
				return;
			}
		}
		markerManager?.setBoundariesVisible(showBoundaries);
	}

	async function fetchTags() {
		try {
			const res = await fetch('/api/tags');
			if (res.ok) availableTags = await res.json();
		} catch (err) {
			console.error('Failed to fetch tags:', err);
		}
	}

	async function runVisualSearch(e) {
		if (e) e.preventDefault();
		const q = searchInput.trim();
		searchError = '';

		if (!q) {
			clearSearch();
			return;
		}
		if (q.length < 2) {
			searchError = 'Type at least 2 characters';
			return;
		}

		searching = true;
		try {
			const params = new URLSearchParams({ q, limit: '24' });
			if (selectedTag) params.set('tag', selectedTag);

			const res = await fetch(`/api/murals/search?${params.toString()}`);
			const data = await res.json();
			if (!res.ok) {
				searchError = data.error || 'Search failed';
				return;
			}

			activeSearchQuery = q;
			selectedArea = '';
			updateMapData(data.results || []);

			const validCoords = (data.results || []).filter(
				(m) => Number.isFinite(m.lng) && Number.isFinite(m.lat)
			);
			if (validCoords.length === 1) {
				map.flyTo({ center: [validCoords[0].lng, validCoords[0].lat], zoom: 15 });
			} else if (validCoords.length > 1) {
				const bounds = new mapboxgl.LngLatBounds();
				for (const m of validCoords.slice(0, 12)) {
					bounds.extend([m.lng, m.lat]);
				}
				map.fitBounds(bounds, { padding: 80, maxZoom: 14, duration: 700 });
			}
		} catch (err) {
			console.error('Visual search failed:', err);
			searchError = 'Connection error';
		} finally {
			searching = false;
		}
	}

	function clearSearch() {
		searchInput = '';
		activeSearchQuery = '';
		searchError = '';
		fetchMurals();
	}

	function toggleTagFilter(tagId) {
		selectedTag = selectedTag === tagId ? '' : tagId;
		if (activeSearchQuery) {
			runVisualSearch();
		} else {
			fetchMurals();
		}
	}

	function selectTagFromLightbox(tagId) {
		closeLightbox();
		selectedTag = tagId;
		activeSearchQuery = '';
		searchInput = '';
		fetchMurals();
	}

	function selectSimilarMural(similarMural) {
		editing = false;
		let idx = currentMurals.findIndex((m) => m.id === similarMural.id);
		if (idx < 0) {
			currentMurals = [similarMural, ...currentMurals];
			idx = 0;
		}
		lightboxIndex = idx;

		if (map && Number.isFinite(similarMural.lng) && Number.isFinite(similarMural.lat)) {
			map.flyTo({
				center: [similarMural.lng, similarMural.lat],
				zoom: Math.max(map.getZoom(), 15),
				duration: 700
			});
		}
	}

	// Admin auth & pending moderation
	async function checkAuth() {
		try {
			const res = await fetch('/api/login');
			const data = await res.json();
			isLoggedIn = data.authenticated;
		} catch {}
	}

	async function logout() {
		await fetch('/api/logout', { method: 'POST' });
		isLoggedIn = false;
		if (viewingPending) {
			viewingPending = false;
			pendingMurals = [];
		}
	}

	function togglePending() {
		viewingPending = !viewingPending;
		if (viewingPending) {
			fetchPendingMurals();
		} else {
			pendingMurals = [];
		}
	}

	async function fetchPendingMurals() {
		try {
			const res = await fetch('/api/murals?status=pending');
			pendingMurals = await res.json();
		} catch (err) {
			console.error('Failed to fetch pending murals:', err);
		}
	}

	async function updatePendingStatus(mural, status) {
		try {
			const res = await fetch('/api/murals/edit', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					id: mural.id,
					name: mural.name || '',
					address: mural.address || '',
					artist: mural.artist || '',
					neighborhood: mural.neighborhood || '',
					status
				})
			});
			if (res.ok) {
				pendingMurals = pendingMurals.filter((m) => m.id !== mural.id);
			}
		} catch (err) {
			console.error(`Failed to mark mural ${status}:`, err);
		}
	}

	// Lightbox & inline editing
	function closeLightbox() {
		lightboxIndex = -1;
		editing = false;
	}

	function navigateLightbox(dir) {
		if (currentMurals.length === 0) return;
		editing = false;
		lightboxIndex = (lightboxIndex + dir + currentMurals.length) % currentMurals.length;
	}

	async function flagMural() {
		if (!lightbox) return;
		try {
			const res = await fetch('/api/murals', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id: lightbox.id })
			});
			const data = await res.json();
			currentMurals[lightboxIndex] = {
				...currentMurals[lightboxIndex],
				flag_count: nextFlagCount(currentMurals[lightboxIndex].flag_count, res.ok, data)
			};
		} catch (err) {
			console.error('Failed to flag mural:', err);
		}
	}

	function startEditing() {
		if (!lightbox) return;
		editName = lightbox.name || '';
		editAddress = lightbox.address || '';
		editArtist = lightbox.artist || '';
		editNeighborhood = lightbox.neighborhood || '';
		editStatus = lightbox.status || 'approved';
		editing = true;
	}

	async function saveEdit() {
		if (!lightbox) return;
		saving = true;
		try {
			const res = await fetch('/api/murals/edit', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					id: lightbox.id,
					name: editName,
					address: editAddress,
					artist: editArtist,
					neighborhood: editNeighborhood,
					status: editStatus
				})
			});
			const data = await res.json();
			if (res.ok) {
				currentMurals[lightboxIndex] = {
					...currentMurals[lightboxIndex],
					name: data.name,
					title: data.title,
					address: data.address,
					artist: data.artist,
					neighborhood: data.neighborhood,
					status: data.status
				};
				editing = false;
			}
		} catch (err) {
			console.error('Failed to save edit:', err);
		} finally {
			saving = false;
		}
	}

	// Pin-drop & photo submission
	function enterPinDrop() {
		pinDropMode = true;
		map.getCanvas().style.cursor = 'crosshair';
	}

	function revokeUploadPreview() {
		if (uploadPreview && uploadPreview.startsWith('blob:')) {
			URL.revokeObjectURL(uploadPreview);
		}
		uploadPreview = '';
	}

	function resetPhotoUpload() {
		uploadedImageUrl = '';
		revokeUploadPreview();
		uploadError = '';
		submitError = '';
		screening = null;
		screeningLoading = false;
	}

	function cancelPinDrop() {
		geocodeAbortController?.abort();
		geocodeAbortController = null;
		geocodingLoading = false;
		pinDropMode = false;
		submitPanel = false;
		pinLocation = null;
		resetPhotoUpload();
		submitAddress = '';
		submitNeighborhood = '';
		submitArtist = '';
		addressEditedByUser = false;
		neighborhoodEditedByUser = false;
		locationFromExif = false;
		map.getCanvas().style.cursor = '';
		if (tempMarker) {
			tempMarker.remove();
			tempMarker = null;
		}
	}

	async function lookupPinAddress(lng, lat) {
		geocodeAbortController?.abort();
		const controller = new AbortController();
		geocodeAbortController = controller;
		geocodingLoading = true;

		try {
			const { address, neighborhood } = await reverseGeocode({
				lng,
				lat,
				token: PUBLIC_MAPBOX_TOKEN,
				signal: controller.signal
			});
			if (controller.signal.aborted) return;
			if (!addressEditedByUser && address) submitAddress = address;
			if (!neighborhoodEditedByUser && neighborhood) submitNeighborhood = neighborhood;
		} catch (err) {
			if (err?.name !== 'AbortError') {
				console.error('Reverse geocode failed:', err);
			}
		} finally {
			if (geocodeAbortController === controller) {
				geocodingLoading = false;
			}
		}
	}

	async function screenUploadedImage(imageUrl, coords) {
		screeningLoading = true;
		submitError = '';
		try {
			const res = await fetch('/api/murals/screen', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					image_url: imageUrl,
					lat: coords?.lat,
					lng: coords?.lng
				})
			});
			if (res.ok) screening = await res.json();
		} catch (err) {
			console.error('Pre-submit screening error:', err);
		} finally {
			screeningLoading = false;
		}
	}

	async function handleFileSelect(e) {
		const file = e.target.files?.[0];
		if (!file) return;

		uploadError = '';
		submitError = '';
		screening = null;

		if (!ALLOWED_TYPES.includes(file.type)) {
			uploadError = 'Only JPEG, PNG, and WebP images allowed';
			return;
		}
		if (file.size > MAX_FILE_SIZE) {
			uploadError = 'Image must be under 10MB';
			return;
		}

		revokeUploadPreview();
		uploadPreview = URL.createObjectURL(file);

		// Extract GPS from EXIF (lazy-load exifr)
		try {
			const { default: exifr } = await import('exifr');
			const gps = await exifr.gps(file);
			if (gps?.latitude && gps?.longitude) {
				locationFromExif = true;
				pinLocation = { lat: gps.latitude, lng: gps.longitude };
				submitPanel = true;

				map.flyTo({ center: [gps.longitude, gps.latitude], zoom: 17 });
				placeTempMarker(gps.longitude, gps.latitude);
				lookupPinAddress(gps.longitude, gps.latitude);
			}
		} catch {
			// No GPS data — user will drop pin on map
		}

		uploading = true;
		try {
			const formData = new FormData();
			formData.append('file', file);
			formData.append('upload_preset', PUBLIC_CLOUDINARY_UPLOAD_PRESET);
			formData.append('folder', 'detroit-murals/user');

			const res = await fetch(
				`https://api.cloudinary.com/v1_1/${PUBLIC_CLOUDINARY_CLOUD_NAME}/image/upload`,
				{ method: 'POST', body: formData }
			);
			const data = await res.json();
			uploadedImageUrl = data.secure_url || '';

			if (uploadedImageUrl) {
				screenUploadedImage(uploadedImageUrl, pinLocation);
			}
		} catch (err) {
			console.error('Upload failed:', err);
			uploadedImageUrl = '';
			uploadError = 'Upload failed — please try again';
		} finally {
			uploading = false;
		}
	}

	async function submitMural() {
		if (!uploadedImageUrl || !pinLocation) return;

		submitting = true;
		submitError = '';
		try {
			const res = await fetch('/api/murals/submit', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					image_url: uploadedImageUrl,
					lat: pinLocation.lat,
					lng: pinLocation.lng,
					address: submitAddress || undefined,
					neighborhood: submitNeighborhood || undefined,
					artist: submitArtist || undefined
				})
			});

			const data = await res.json();
			if (res.ok) {
				cancelPinDrop();
				submitSuccess = true;
				setTimeout(() => {
					submitSuccess = false;
				}, 4000);
				fetchMurals();
			} else {
				if (data.screening) screening = data.screening;
				submitError = data.error || 'Submission failed';
			}
		} catch (err) {
			console.error('Submit failed:', err);
			submitError = 'Connection error';
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head>
	<title>{shareMeta.title}</title>
	<meta name="description" content={shareMeta.description} />
	<meta property="og:type" content="website" />
	<meta property="og:title" content={shareMeta.title} />
	<meta property="og:description" content={shareMeta.description} />
	<meta property="og:url" content={shareMeta.url} />
	{#if shareMeta.imageUrl}
		<meta property="og:image" content={shareMeta.imageUrl} />
		<meta name="twitter:card" content="summary_large_image" />
	{:else}
		<meta name="twitter:card" content="summary" />
	{/if}
</svelte:head>

<div class="relative w-screen h-dvh">
	<div bind:this={mapContainer} class="w-full h-full"></div>

	<MapControls
		bind:searchInput
		{activeSearchQuery}
		{searching}
		{searchError}
		{availableTags}
		{selectedTag}
		{areas}
		{selectedArea}
		{showBoundaries}
		{missingOnly}
		{pinDropMode}
		{isLoggedIn}
		{viewingPending}
		resultCount={currentMurals.length}
		{isMobile}
		onsearch={runVisualSearch}
		onclearsearch={clearSearch}
		ontoggletag={toggleTagFilter}
		onselectarea={selectArea}
		ontoggleboundaries={toggleBoundaries}
		ontogglemissing={() => {
			missingOnly = !missingOnly;
			fetchMurals();
		}}
		onenterpindrop={enterPinDrop}
		oncancelpindrop={cancelPinDrop}
		ontogglepending={togglePending}
		onopenlogin={() => {
			showLoginPrompt = true;
		}}
		onlogout={logout}
	/>

	{#if submitSuccess}
		<div class="absolute top-28 md:top-20 left-1/2 -translate-x-1/2 z-10 bg-green-500/90 backdrop-blur-sm text-white px-6 py-3 rounded-lg shadow-lg text-sm font-medium">
			Submitted for review — thanks!
		</div>
	{/if}

	{#if viewingPending}
		<PendingPanel
			murals={pendingMurals}
			onapprove={(m) => updatePendingStatus(m, 'approved')}
			onreject={(m) => updatePendingStatus(m, 'rejected')}
			onclose={togglePending}
			{isMobile}
		/>
	{/if}

	<AdminLoginModal
		open={showLoginPrompt}
		onsuccess={() => {
			isLoggedIn = true;
			showLoginPrompt = false;
		}}
		onclose={() => {
			showLoginPrompt = false;
		}}
	/>

	{#if pinDropMode && !submitPanel}
		<div class="absolute top-28 md:top-20 left-1/2 -translate-x-1/2 z-10 bg-blue-500/90 backdrop-blur-sm text-white px-6 py-3 rounded-lg shadow-lg text-base md:text-sm font-medium">
			{isMobile ? 'Tap' : 'Click'} the map to place your mural
		</div>
	{/if}

	{#if submitPanel}
		<SubmitPanel
			{uploadPreview}
			{uploadedImageUrl}
			{uploading}
			{uploadError}
			{submitting}
			{submitError}
			{screening}
			{screeningLoading}
			{pinLocation}
			{pinDropMode}
			{locationFromExif}
			{geocodingLoading}
			bind:submitAddress
			bind:submitNeighborhood
			bind:submitArtist
			onaddressinput={() => {
				addressEditedByUser = submitAddress.trim().length > 0;
			}}
			onneighborhoodinput={() => {
				neighborhoodEditedByUser = submitNeighborhood.trim().length > 0;
			}}
			onfileselect={handleFileSelect}
			onresetphoto={resetPhotoUpload}
			onsubmit={submitMural}
			oncancel={cancelPinDrop}
			{isMobile}
		/>
	{/if}
</div>

{#if lightbox}
	<MuralLightbox
		mural={lightbox}
		murals={currentMurals}
		index={lightboxIndex}
		{isLoggedIn}
		{editing}
		bind:editName
		bind:editAddress
		bind:editArtist
		bind:editNeighborhood
		bind:editStatus
		{saving}
		onnavigate={navigateLightbox}
		onclose={closeLightbox}
		onflag={flagMural}
		onstartedit={startEditing}
		oncanceledit={() => {
			editing = false;
		}}
		onsaveedit={saveEdit}
		onselectsimilar={selectSimilarMural}
		onselecttag={selectTagFromLightbox}
		{isMobile}
	/>
{/if}
