<!-- Main map page — renders fullscreen Mapbox GL map with visual search, style tag filters, clustered mural markers, lightbox, and screened mural submission -->
<script>
	import { onMount } from 'svelte';
	import { PUBLIC_MAPBOX_TOKEN, PUBLIC_CLOUDINARY_CLOUD_NAME, PUBLIC_CLOUDINARY_UPLOAD_PRESET } from '$env/static/public';
	import mapboxgl from 'mapbox-gl';
	import 'mapbox-gl/dist/mapbox-gl.css';
	import { cloudinaryUrl } from '$lib/cloudinary.js';
	import { nextFlagCount } from '$lib/flagging.js';
	import { MURAL_TAG_MAP } from '$lib/vision-config.js';
	import MuralLightbox from '$lib/MuralLightbox.svelte';
	import SubmitPanel from '$lib/SubmitPanel.svelte';
	import BottomSheet from '$lib/BottomSheet.svelte';
	import PendingPanel from '$lib/PendingPanel.svelte';

	let mapContainer;
	let map;
	let areas = $state([]);
	let selectedArea = $state('');
	let missingOnly = $state(false);

	// Visual search & auto-tag filter state
	let availableTags = $state([]);
	let selectedTag = $state('');
	let searchInput = $state('');
	let activeSearchQuery = $state('');
	let searching = $state(false);
	let searchError = $state('');

	// Lightbox state
	let currentMurals = $state([]);
	let lightboxIndex = $state(-1);
	let lightbox = $derived(lightboxIndex >= 0 ? currentMurals[lightboxIndex] : null);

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
	let submitArtist = $state('');
	let locationFromExif = $state(false);
	let screening = $state(null);
	let screeningLoading = $state(false);

	// Admin state
	let isLoggedIn = $state(false);
	let showLoginPrompt = $state(false);
	let loginPassword = $state('');
	let loginError = $state('');
	let viewingPending = $state(false);
	let pendingMurals = $state([]);

	// Upload validation
	let uploadError = $state('');
	const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
	const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

	// Submit feedback
	let submitSuccess = $state(false);

	// Neighborhood boundaries toggle
	let showBoundaries = $state(false);
	let boundariesLoaded = false;

	// Mobile detection and UI state
	let isMobile = $state(typeof window !== 'undefined' && window.innerWidth < 768);
	let mobileMenuSheet = $state(false);

	// Thumbnail markers
	let thumbnailMarkers = [];
	let clusterMarkers = [];

	const DETROIT_CENTER = [-83.09, 42.35];
	const DEFAULT_ZOOM = 12;
	const SOURCE_ID = 'murals';

	onMount(() => {
		mapboxgl.accessToken = PUBLIC_MAPBOX_TOKEN;

		map = new mapboxgl.Map({
			container: mapContainer,
			style: 'mapbox://styles/mapbox/streets-v12',
			center: DETROIT_CENTER,
			zoom: DEFAULT_ZOOM
		});

		map.addControl(new mapboxgl.NavigationControl(), 'top-right');

		const onResize = debounce(() => { isMobile = window.innerWidth < 768; }, 200);
		window.addEventListener('resize', onResize);

		map.on('load', () => {
			setupClusterSource();
			fetchMurals();
			fetchAreas();
			fetchTags();
			checkAuth();
		});

		map.on('moveend', debounce(() => {
			if (activeSearchQuery) {
				renderThumbnails();
				renderClusterThumbnails();
				return;
			}
			fetchMurals();
			renderThumbnails();
			renderClusterThumbnails();
		}, 300));

		// Pin-drop click handler
		map.on('click', (e) => {
			if (!pinDropMode) return;

			pinLocation = { lng: e.lngLat.lng, lat: e.lngLat.lat };

			// Move or create temp marker
			if (tempMarker) {
				tempMarker.setLngLat([pinLocation.lng, pinLocation.lat]);
			} else {
				tempMarker = new mapboxgl.Marker({ color: '#3b82f6' })
					.setLngLat([pinLocation.lng, pinLocation.lat])
					.addTo(map);
			}

			submitPanel = true;

			// Re-run proximity duplicate check if photo is already uploaded
			if (uploadedImageUrl) {
				screenUploadedImage(uploadedImageUrl, pinLocation);
			}
		});

		function onKeydown(e) {
			if (e.key === 'Escape') {
				if (pinDropMode) cancelPinDrop();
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
			clearThumbnails();
			clearClusterMarkers();
			map.remove();
		};
	});

	function debounce(fn, ms) {
		let timer;
		return (...args) => {
			clearTimeout(timer);
			timer = setTimeout(() => fn(...args), ms);
		};
	}

	function setupClusterSource() {
		map.addSource(SOURCE_ID, {
			type: 'geojson',
			data: { type: 'FeatureCollection', features: [] },
			cluster: true,
			clusterMaxZoom: 14,
			clusterRadius: 30
		});

		// Invisible cluster layer — kept for queryRenderedFeatures; HTML markers handle visuals
		map.addLayer({
			id: 'clusters',
			type: 'circle',
			source: SOURCE_ID,
			filter: ['has', 'point_count'],
			paint: {
				'circle-color': 'transparent',
				'circle-radius': 36,
				'circle-stroke-width': 0
			}
		});

		// Hidden circle layer for click detection on unclustered points
		map.addLayer({
			id: 'unclustered-point',
			type: 'circle',
			source: SOURCE_ID,
			filter: ['!', ['has', 'point_count']],
			paint: {
				'circle-color': 'transparent',
				'circle-radius': 24,
				'circle-stroke-width': 0
			}
		});

		map.on('click', 'unclustered-point', (e) => {
			if (pinDropMode) return;
			const clickedId = e.features[0].properties.id;
			const idx = currentMurals.findIndex((m) => m.id === clickedId);
			if (idx >= 0) lightboxIndex = idx;
		});

		map.on('mouseenter', 'unclustered-point', () => { if (!pinDropMode) map.getCanvas().style.cursor = 'pointer'; });
		map.on('mouseleave', 'unclustered-point', () => { if (!pinDropMode) map.getCanvas().style.cursor = ''; });

		// Neighborhood boundary layers (hidden by default)
		map.addSource('neighborhoods', {
			type: 'geojson',
			data: { type: 'FeatureCollection', features: [] }
		});

		map.addLayer({
			id: 'neighborhood-fill',
			type: 'fill',
			source: 'neighborhoods',
			paint: {
				'fill-color': '#d4a574',
				'fill-opacity': 0.1
			},
			layout: { visibility: 'none' }
		}, 'clusters');

		map.addLayer({
			id: 'neighborhood-outline',
			type: 'line',
			source: 'neighborhoods',
			paint: {
				'line-color': '#d4a574',
				'line-width': 2,
				'line-opacity': 0.6
			},
			layout: { visibility: 'none' }
		}, 'clusters');

		map.addLayer({
			id: 'neighborhood-label',
			type: 'symbol',
			source: 'neighborhoods',
			layout: {
				'text-field': ['get', 'neighborhood'],
				'text-font': ['DIN Pro Medium', 'Arial Unicode MS Bold'],
				'text-size': 12,
				visibility: 'none'
			},
			paint: {
				'text-color': '#8B6914',
				'text-halo-color': '#fff',
				'text-halo-width': 1.5
			}
		});
	}

	function clearThumbnails() {
		thumbnailMarkers.forEach((m) => m.remove());
		thumbnailMarkers = [];
	}

	function clearClusterMarkers() {
		clusterMarkers.forEach((m) => m.remove());
		clusterMarkers = [];
	}

	function renderClusterThumbnails() {
		clearClusterMarkers();
		if (!map || !map.getSource(SOURCE_ID)) return;

		const features = map.queryRenderedFeatures({ layers: ['clusters'] });
		const source = map.getSource(SOURCE_ID);

		for (const feature of features) {
			const clusterId = feature.properties.cluster_id;
			const count = feature.properties.point_count;
			const [lng, lat] = feature.geometry.coordinates;

			source.getClusterLeaves(clusterId, 1, 0, (err, leaves) => {
				if (err || !leaves?.length) return;
				const imageUrl = leaves[0].properties.image_url;
				if (!imageUrl && !missingOnly) return;

				const clusterSize = isMobile ? 48 : 72;
				const el = document.createElement('div');
				el.style.cssText = `position: relative; width: ${clusterSize}px; height: ${clusterSize}px; cursor: pointer;`;

				if (imageUrl) {
					const img = document.createElement('img');
					img.src = cloudinaryUrl(imageUrl, { width: clusterSize * 2, height: clusterSize * 2 });
					img.alt = '';
					img.loading = 'lazy';
					img.style.cssText = 'width: 100%; height: 100%; border-radius: 50%; object-fit: cover; border: 3px solid #d4a574; box-shadow: 0 2px 6px rgba(0,0,0,0.3);';
					img.onerror = () => {
						el.style.cssText += 'background: #d4a574; border-radius: 50%;';
						img.remove();
					};
					el.appendChild(img);
				} else {
					el.style.cssText += `background: #374151; border-radius: 50%; border: 3px solid #6b7280; box-shadow: 0 2px 6px rgba(0,0,0,0.3); display: flex; align-items: center; justify-content: center;`;
					el.innerHTML += `<svg xmlns="http://www.w3.org/2000/svg" width="${clusterSize * 0.45}" height="${clusterSize * 0.45}" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;
				}

				const badge = document.createElement('div');
				badge.textContent = count > 999 ? '999+' : count;
				badge.style.cssText = `position: absolute; top: -4px; right: -4px; background: ${imageUrl ? '#d4a574' : '#6b7280'}; color: white; border-radius: 999px; font-size: 11px; font-weight: bold; padding: 2px 6px; min-width: 20px; text-align: center; box-shadow: 0 1px 3px rgba(0,0,0,0.3);`;

				el.appendChild(badge);

				el.addEventListener('click', (e) => {
					e.stopPropagation();
					if (pinDropMode) return;
					source.getClusterExpansionZoom(clusterId, (err, zoom) => {
						if (err) return;
						map.easeTo({ center: [lng, lat], zoom: zoom + 1 });
					});
				});

				const marker = new mapboxgl.Marker({ element: el }).setLngLat([lng, lat]).addTo(map);
				clusterMarkers.push(marker);
			});
		}
	}

	function renderThumbnails() {
		clearThumbnails();
		if (!map || !map.getSource(SOURCE_ID)) return;

		const features = map.queryRenderedFeatures({ layers: ['unclustered-point'] });

		for (const feature of features) {
			const props = feature.properties;
			if (!props.image_url && !missingOnly) continue;
			const [lng, lat] = feature.geometry.coordinates;
			const flagged = (props.flag_count || 0) > 0;

			const thumbSize = isMobile ? 96 : 144;
			const el = document.createElement('div');

			let marker;

			if (props.image_url) {
				el.style.cssText = `
					width: ${thumbSize}px; height: ${thumbSize}px; border-radius: 50%; overflow: hidden;
					border: 3px solid ${flagged ? '#999' : '#d4a574'};
					box-shadow: 0 2px 6px rgba(0,0,0,0.3);
					cursor: pointer; background: #222;
					opacity: ${flagged ? '0.5' : '1'};
				`;

				const img = document.createElement('img');
				img.src = cloudinaryUrl(props.image_url, { width: thumbSize * 2, height: thumbSize * 2 });
				img.alt = '';
				img.loading = 'lazy';
				img.style.cssText = 'width: 100%; height: 100%; object-fit: cover;';
				el.appendChild(img);

				img.onerror = () => {
					marker?.remove();
					thumbnailMarkers = thumbnailMarkers.filter((m) => m !== marker);
					currentMurals = currentMurals.filter((m) => m.id !== props.id);
				};
			} else {
				const iconSize = Math.round(thumbSize * 0.4);
				el.style.cssText = `
					width: ${thumbSize}px; height: ${thumbSize}px; border-radius: 50%;
					border: 3px solid #6b7280; box-shadow: 0 2px 6px rgba(0,0,0,0.3);
					cursor: pointer; background: #374151;
					display: flex; align-items: center; justify-content: center;
				`;
				el.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${iconSize}" height="${iconSize}" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;
			}

			el.addEventListener('click', (e) => {
				e.stopPropagation();
				if (pinDropMode) return;
				const idx = currentMurals.findIndex((m) => m.id === props.id);
				if (idx >= 0) lightboxIndex = idx;
			});

			marker = new mapboxgl.Marker({ element: el })
				.setLngLat([lng, lat])
				.addTo(map);

			thumbnailMarkers.push(marker);
		}
	}

	function updateMapData(murals) {
		currentMurals = murals;

		const geojson = {
			type: 'FeatureCollection',
			features: murals.map((m) => ({
				type: 'Feature',
				geometry: { type: 'Point', coordinates: [m.lng, m.lat] },
				properties: {
					id: m.id,
					mural_id: m.mural_id,
					title: m.title,
					address: m.address,
					artist: m.artist,
					neighborhood: m.neighborhood,
					image_url: m.image_url,
					notes: m.notes,
					flag_count: m.flag_count || 0
				}
			}))
		};

		const source = map.getSource(SOURCE_ID);
		if (source) {
			source.setData(geojson);
			map.once('idle', () => {
				renderThumbnails();
				renderClusterThumbnails();
			});
		}
	}

	async function fetchMurals() {
		if (activeSearchQuery) return;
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

	async function fetchMuralsByNeighborhood(name) {
		try {
			const params = new URLSearchParams({ neighborhood: name });
			if (missingOnly) params.set('missingOnly', 'true');
			if (selectedTag) params.set('tag', selectedTag);

			const res = await fetch(`/api/murals?${params.toString()}`);
			const data = await res.json();
			updateMapData(data);
		} catch (err) {
			console.error('Failed to fetch murals by neighborhood:', err);
		}
	}

	async function fetchAreas() {
		try {
			const res = await fetch('/api/areas');
			areas = await res.json();
		} catch (err) {
			console.error('Failed to fetch areas:', err);
		}
	}

	async function fetchTags() {
		try {
			const res = await fetch('/api/tags');
			if (res.ok) {
				availableTags = await res.json();
			}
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
			updateMapData(data.results || []);

			// Frame matching murals on the map
			const validCoords = (data.results || []).filter((m) => Number.isFinite(m.lng) && Number.isFinite(m.lat));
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

	// Admin auth
	async function checkAuth() {
		try {
			const res = await fetch('/api/login');
			const data = await res.json();
			isLoggedIn = data.authenticated;
		} catch {}
	}

	async function login() {
		loginError = '';
		try {
			const res = await fetch('/api/login', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ password: loginPassword })
			});
			if (res.ok) {
				isLoggedIn = true;
				showLoginPrompt = false;
				loginPassword = '';
			} else {
				loginError = 'Invalid password';
			}
		} catch {
			loginError = 'Connection error';
		}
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
			const data = await res.json();
			pendingMurals = data;
		} catch (err) {
			console.error('Failed to fetch pending murals:', err);
		}
	}

	async function approvePending(mural) {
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
					status: 'approved'
				})
			});
			if (res.ok) {
				pendingMurals = pendingMurals.filter((m) => m.id !== mural.id);
			}
		} catch (err) {
			console.error('Failed to approve mural:', err);
		}
	}

	async function rejectPending(mural) {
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
					status: 'rejected'
				})
			});
			if (res.ok) {
				pendingMurals = pendingMurals.filter((m) => m.id !== mural.id);
			}
		} catch (err) {
			console.error('Failed to reject mural:', err);
		}
	}

	// Lightbox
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

	// Edit mode
	function startEditing() {
		if (!lightbox) return;
		editName = lightbox.name || '';
		editAddress = lightbox.address || '';
		editArtist = lightbox.artist || '';
		editNeighborhood = lightbox.neighborhood || '';
		editStatus = lightbox.status || 'approved';
		editing = true;
	}

	function cancelEditing() {
		editing = false;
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

	// Pin-drop mode
	function enterPinDrop() {
		pinDropMode = true;
		map.getCanvas().style.cursor = 'crosshair';
	}

	function resetPhotoUpload() {
		uploadedImageUrl = '';
		uploadPreview = '';
		uploadError = '';
		submitError = '';
		screening = null;
		screeningLoading = false;
	}

	function cancelPinDrop() {
		pinDropMode = false;
		submitPanel = false;
		pinLocation = null;
		resetPhotoUpload();
		submitAddress = '';
		submitArtist = '';
		locationFromExif = false;
		map.getCanvas().style.cursor = '';
		if (tempMarker) {
			tempMarker.remove();
			tempMarker = null;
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
			if (res.ok) {
				screening = await res.json();
			}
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

		// Validate file type and size
		if (!ALLOWED_TYPES.includes(file.type)) {
			uploadError = 'Only JPEG, PNG, and WebP images allowed';
			return;
		}
		if (file.size > MAX_FILE_SIZE) {
			uploadError = 'Image must be under 10MB';
			return;
		}

		// Local preview
		uploadPreview = URL.createObjectURL(file);

		// Extract GPS from EXIF (lazy-load exifr)
		try {
			const { default: exifr } = await import('exifr');
			const gps = await exifr.gps(file);
			if (gps?.latitude && gps?.longitude) {
				locationFromExif = true;
				pinLocation = { lat: gps.latitude, lng: gps.longitude };
				submitPanel = true;

				// Move map to photo location and place marker
				map.flyTo({ center: [gps.longitude, gps.latitude], zoom: 17 });
				if (tempMarker) {
					tempMarker.setLngLat([gps.longitude, gps.latitude]);
				} else {
					tempMarker = new mapboxgl.Marker({ color: '#3b82f6' })
						.setLngLat([gps.longitude, gps.latitude])
						.addTo(map);
				}
			}
		} catch {
			// No GPS data — user will need to click the map
		}

		// Upload to Cloudinary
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
					artist: submitArtist || undefined
				})
			});

			const data = await res.json();
			if (res.ok) {
				cancelPinDrop();
				submitSuccess = true;
				setTimeout(() => { submitSuccess = false; }, 4000);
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

<div class="relative w-screen h-dvh">
	<div bind:this={mapContainer} class="w-full h-full"></div>

	<!-- Desktop controls (top-left) -->
	<div class="hidden md:flex flex-col absolute top-4 left-4 z-10 gap-2 max-w-[calc(100vw-8rem)]">
		<div class="flex items-center gap-2 flex-wrap">
			<!-- Multimodal visual search bar (native form submission is IME-safe) -->
			<form onsubmit={runVisualSearch} class="flex items-center bg-white/95 backdrop-blur-sm rounded-lg shadow-lg border border-gray-200 overflow-hidden">
				<label for="desktop-mural-search" class="sr-only">Search murals by visual style, subject, or artist</label>
				<input
					id="desktop-mural-search"
					type="search"
					bind:value={searchInput}
					placeholder="Search style or subject (e.g. floral portrait)..."
					class="w-64 px-3 py-2 text-sm text-gray-800 bg-transparent focus:outline-none placeholder:text-gray-400"
				/>
				{#if activeSearchQuery || searchInput}
					<button
						type="button"
						onclick={clearSearch}
						aria-label="Clear search"
						class="px-2 text-gray-400 hover:text-gray-700 cursor-pointer text-base"
					>
						&times;
					</button>
				{/if}
				<button
					type="submit"
					disabled={searching}
					class="px-3 py-2 bg-[#d4a574] hover:bg-[#c4955f] text-white text-sm font-medium cursor-pointer transition-colors disabled:opacity-60"
				>
					{searching ? '...' : 'Search'}
				</button>
			</form>

			<button
				type="button"
				onclick={() => { missingOnly = !missingOnly; fetchMurals(); }}
				class="backdrop-blur-sm px-4 py-2 rounded-lg shadow-lg text-sm font-medium cursor-pointer transition-colors
					{missingOnly
						? 'bg-[#d4a574]/90 text-white hover:bg-[#c4955f]'
						: 'bg-white/90 text-gray-800 border border-gray-200 hover:bg-white'}"
			>
				No Photo
			</button>

			{#if !pinDropMode}
				<button
					type="button"
					onclick={enterPinDrop}
					class="bg-blue-500/90 backdrop-blur-sm text-white px-4 py-2 rounded-lg shadow-lg text-sm font-medium cursor-pointer hover:bg-blue-600 transition-colors"
				>
					+ Add Mural
				</button>
			{:else}
				<button
					type="button"
					onclick={cancelPinDrop}
					class="bg-red-500/90 backdrop-blur-sm text-white px-4 py-2 rounded-lg shadow-lg text-sm font-medium cursor-pointer hover:bg-red-600 transition-colors"
				>
					Cancel
				</button>
			{/if}

			{#if isLoggedIn}
				<button
					type="button"
					onclick={togglePending}
					class="backdrop-blur-sm px-4 py-2 rounded-lg shadow-lg text-sm font-medium cursor-pointer transition-colors
						{viewingPending ? 'bg-orange-500/90 text-white hover:bg-orange-600' : 'bg-white/90 text-gray-800 border border-gray-200 hover:bg-white'}"
				>
					{viewingPending ? 'Exit Pending' : 'Pending'}
				</button>
				<button
					type="button"
					onclick={logout}
					class="bg-white/90 backdrop-blur-sm text-gray-500 px-3 py-2 rounded-lg shadow-lg text-sm cursor-pointer hover:bg-white border border-gray-200 transition-colors"
				>
					Logout
				</button>
			{:else}
				<button
					type="button"
					onclick={() => { showLoginPrompt = true; }}
					class="bg-white/90 backdrop-blur-sm text-gray-400 w-9 h-9 rounded-lg shadow-lg text-sm cursor-pointer hover:bg-white border border-gray-200 transition-colors flex items-center justify-center"
					title="Admin login"
				>
					<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
						<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
						<path d="M7 11V7a5 5 0 0110 0v4"/>
					</svg>
				</button>
			{/if}
		</div>

		<!-- Auto-tag filter pills -->
		{#if availableTags.length > 0}
			<div class="flex items-center gap-1.5 overflow-x-auto pb-1">
				{#each availableTags as tag (tag.id)}
					<button
						type="button"
						onclick={() => toggleTagFilter(tag.id)}
						class="shrink-0 px-3 py-1 rounded-full text-xs font-medium shadow-sm backdrop-blur-sm cursor-pointer transition-colors
							{selectedTag === tag.id
								? 'bg-[#d4a574] text-white border border-[#c4955f]'
								: 'bg-white/90 text-gray-700 border border-gray-200 hover:bg-white'}"
					>
						{tag.label} <span class="opacity-65">({tag.count})</span>
					</button>
				{/each}
			</div>
		{/if}

		{#if searchError}
			<div class="self-start px-3 py-1.5 rounded-lg bg-red-500/90 text-white text-xs shadow">
				{searchError}
			</div>
		{:else if activeSearchQuery}
			<div class="self-start flex items-center gap-2 px-3 py-1.5 rounded-lg bg-gray-900/85 backdrop-blur-sm text-white text-xs shadow-lg">
				<span>Showing {currentMurals.length} visual match{currentMurals.length === 1 ? '' : 'es'} for "{activeSearchQuery}"{#if selectedTag} in {MURAL_TAG_MAP[selectedTag]?.label || selectedTag}{/if}</span>
				<button
					type="button"
					onclick={clearSearch}
					class="underline text-[#f6dec1] hover:text-white cursor-pointer"
				>
					Clear
				</button>
			</div>
		{/if}
	</div>

	<!-- Mobile top search & tag bar -->
	<div class="md:hidden fixed top-3 inset-x-3 z-10 flex flex-col gap-2">
		<form onsubmit={runVisualSearch} class="flex items-center bg-white/95 backdrop-blur-sm rounded-xl shadow-lg border border-gray-200 overflow-hidden">
			<label for="mobile-mural-search" class="sr-only">Search murals by visual style, subject, or artist</label>
			<input
				id="mobile-mural-search"
				type="search"
				bind:value={searchInput}
				placeholder="Search style or subject..."
				class="flex-1 px-3 py-2.5 text-sm text-gray-800 bg-transparent focus:outline-none placeholder:text-gray-400"
			/>
			{#if activeSearchQuery || searchInput}
				<button
					type="button"
					onclick={clearSearch}
					aria-label="Clear search"
					class="px-2.5 text-gray-400 text-lg"
				>
					&times;
				</button>
			{/if}
			<button
				type="submit"
				disabled={searching}
				class="px-3.5 py-2.5 bg-[#d4a574] text-white text-sm font-medium disabled:opacity-60"
			>
				{searching ? '...' : 'Go'}
			</button>
		</form>

		{#if availableTags.length > 0}
			<div class="flex items-center gap-1.5 overflow-x-auto pb-0.5">
				{#each availableTags as tag (tag.id)}
					<button
						type="button"
						onclick={() => toggleTagFilter(tag.id)}
						class="shrink-0 px-2.5 py-1 rounded-full text-xs font-medium shadow-sm backdrop-blur-sm
							{selectedTag === tag.id
								? 'bg-[#d4a574] text-white'
								: 'bg-white/90 text-gray-700 border border-gray-200'}"
					>
						{tag.label}
					</button>
				{/each}
			</div>
		{/if}

		{#if activeSearchQuery}
			<div class="self-start flex items-center gap-2 px-3 py-1 rounded-lg bg-gray-900/85 text-white text-xs shadow">
				<span>{currentMurals.length} matches for "{activeSearchQuery}"</span>
				<button type="button" onclick={clearSearch} class="underline text-[#f6dec1]">Clear</button>
			</div>
		{/if}
	</div>

	<!-- Mobile controls (bottom bar) -->
	{#if !pinDropMode || !isMobile}
		<div class="md:hidden fixed bottom-0 inset-x-0 z-10 bg-white/95 backdrop-blur-sm border-t border-gray-200 px-3 py-2 flex gap-2 safe-area-pb">
			<button
				type="button"
				onclick={() => { missingOnly = !missingOnly; fetchMurals(); }}
				class="min-h-12 px-3 rounded-lg text-sm font-medium cursor-pointer transition-colors
					{missingOnly
						? 'bg-[#d4a574] text-white'
						: 'bg-gray-100 text-gray-600'}"
				title="Show murals without photos"
			>
				No Photo
			</button>

			{#if !pinDropMode}
				<button
					type="button"
					onclick={enterPinDrop}
					class="flex-1 min-h-12 bg-blue-500 text-white rounded-lg text-sm font-medium cursor-pointer hover:bg-blue-600 transition-colors"
				>
					+ Add Mural
				</button>
			{:else}
				<button
					type="button"
					onclick={cancelPinDrop}
					class="flex-1 min-h-12 bg-red-500 text-white rounded-lg text-sm font-medium cursor-pointer hover:bg-red-600 transition-colors"
				>
					Cancel
				</button>
			{/if}

			<button
				type="button"
				aria-label="More options"
				onclick={() => { mobileMenuSheet = true; }}
				class="min-h-12 w-12 bg-gray-100 text-gray-600 rounded-lg text-lg cursor-pointer hover:bg-gray-200 transition-colors flex items-center justify-center"
			>
				&#8943;
			</button>
		</div>
	{/if}

	<!-- Mobile overflow menu sheet -->
	{#if mobileMenuSheet}
		<BottomSheet open={true} snapPoints={[45]} initialSnap={0} onclose={() => { mobileMenuSheet = false; }}>
			<div class="space-y-2">
				<button
					type="button"
					onclick={() => { missingOnly = !missingOnly; fetchMurals(); mobileMenuSheet = false; }}
					class="w-full min-h-12 text-left px-4 rounded-lg text-base transition-colors
						{missingOnly ? 'text-[#d4a574] font-semibold hover:bg-gray-100' : 'text-gray-800 hover:bg-gray-100'}"
				>
					{missingOnly ? 'Show All Murals' : 'Show Missing Photos'}
				</button>
				{#if isLoggedIn}
					<button
						type="button"
						onclick={() => { togglePending(); mobileMenuSheet = false; }}
						class="w-full min-h-12 text-left px-4 rounded-lg text-base text-gray-800 hover:bg-gray-100 transition-colors"
					>
						{viewingPending ? 'Exit Pending' : 'View Pending'}
					</button>
					<button
						type="button"
						onclick={() => { logout(); mobileMenuSheet = false; }}
						class="w-full min-h-12 text-left px-4 rounded-lg text-base text-red-500 hover:bg-gray-100 transition-colors"
					>
						Logout
					</button>
				{:else}
					<button
						type="button"
						onclick={() => { showLoginPrompt = true; mobileMenuSheet = false; }}
						class="w-full min-h-12 text-left px-4 rounded-lg text-base text-gray-800 hover:bg-gray-100 transition-colors"
					>
						Admin Login
					</button>
				{/if}
			</div>
		</BottomSheet>
	{/if}

	<!-- Submit success banner -->
	{#if submitSuccess}
		<div class="absolute top-28 md:top-20 left-1/2 -translate-x-1/2 z-10 bg-green-500/90 backdrop-blur-sm text-white px-6 py-3 rounded-lg shadow-lg text-sm font-medium">
			Submitted for review — thanks!
		</div>
	{/if}

	<!-- Pending submissions panel -->
	{#if viewingPending}
		<PendingPanel
			murals={pendingMurals}
			onapprove={approvePending}
			onreject={rejectPending}
			onclose={togglePending}
			{isMobile}
		/>
	{/if}

	<!-- Login prompt -->
	{#if showLoginPrompt}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onclick={() => { showLoginPrompt = false; loginError = ''; loginPassword = ''; }}>
			<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<form
				onsubmit={(e) => { e.preventDefault(); login(); }}
				class="bg-white rounded-xl shadow-2xl p-6 w-72 md:w-72 w-[calc(100%-2rem)] max-w-sm mx-4"
				onclick={(e) => e.stopPropagation()}
			>
				<h3 class="text-gray-800 font-semibold text-base mb-4">Admin Login</h3>
				<label for="admin-password" class="sr-only">Admin Password</label>
				<input
					id="admin-password"
					type="password"
					placeholder="Password"
					bind:value={loginPassword}
					class="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm text-gray-800 mb-3 focus:outline-none focus:border-blue-400"
				/>
				{#if loginError}
					<p class="text-red-500 text-xs mb-3">{loginError}</p>
				{/if}
				<div class="flex gap-2">
					<button
						type="button"
						onclick={() => { showLoginPrompt = false; loginError = ''; loginPassword = ''; }}
						class="flex-1 px-4 py-2 rounded-lg border border-gray-200 text-gray-600 text-sm font-medium cursor-pointer hover:bg-gray-50 transition-colors"
					>
						Cancel
					</button>
					<button
						type="submit"
						class="flex-1 px-4 py-2 rounded-lg bg-blue-500 text-white text-sm font-medium cursor-pointer hover:bg-blue-600 transition-colors"
					>
						Login
					</button>
				</div>
			</form>
		</div>
	{/if}

	<!-- Pin-drop instruction banner -->
	{#if pinDropMode && !submitPanel}
		<div class="absolute top-28 md:top-20 left-1/2 -translate-x-1/2 z-10 bg-blue-500/90 backdrop-blur-sm text-white px-6 py-3 rounded-lg shadow-lg text-sm md:text-sm text-base font-medium">
			{isMobile ? 'Tap' : 'Click'} the map to place your mural
		</div>
	{/if}

	<!-- Submit panel -->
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
			bind:submitAddress
			bind:submitArtist
			onfileselect={handleFileSelect}
			onresetphoto={resetPhotoUpload}
			onsubmit={submitMural}
			oncancel={cancelPinDrop}
			{isMobile}
		/>
	{/if}
</div>

<!-- Lightbox -->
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
		oncanceledit={cancelEditing}
		onsaveedit={saveEdit}
		onselectsimilar={selectSimilarMural}
		onselecttag={selectTagFromLightbox}
		{isMobile}
	/>
{/if}
