// Mapbox cluster source and HTML thumbnail/cluster marker manager with stale-callback protection
import mapboxgl from 'mapbox-gl';
import { cloudinaryUrl } from './cloudinary.js';

const CAMERA_OFF_SVG = (size) =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;

/**
 * Manages the clustered GeoJSON source and custom circular HTML photo markers on a Mapbox map.
 */
export function createMuralMarkerManager({
	map,
	sourceId = 'murals',
	getIsMobile,
	getMissingOnly,
	getPinDropMode,
	onSelectMural,
	onBrokenImage
}) {
	let thumbnailMarkers = [];
	let clusterMarkers = [];
	let clusterRenderSeq = 0;

	function setupSource() {
		map.addSource(sourceId, {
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
			source: sourceId,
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
			source: sourceId,
			filter: ['!', ['has', 'point_count']],
			paint: {
				'circle-color': 'transparent',
				'circle-radius': 24,
				'circle-stroke-width': 0
			}
		});

		map.on('click', 'unclustered-point', (e) => {
			if (getPinDropMode()) return;
			const clickedId = e.features?.[0]?.properties?.id;
			if (clickedId != null) onSelectMural(clickedId);
		});

		map.on('mouseenter', 'unclustered-point', () => {
			if (!getPinDropMode()) map.getCanvas().style.cursor = 'pointer';
		});
		map.on('mouseleave', 'unclustered-point', () => {
			if (!getPinDropMode()) map.getCanvas().style.cursor = '';
		});

		// Neighborhood boundary layers (hidden by default, rendered beneath cluster hit layers)
		map.addSource('neighborhoods', {
			type: 'geojson',
			data: { type: 'FeatureCollection', features: [] }
		});

		map.addLayer(
			{
				id: 'neighborhood-fill',
				type: 'fill',
				source: 'neighborhoods',
				paint: {
					'fill-color': '#d4a574',
					'fill-opacity': 0.12
				},
				layout: { visibility: 'none' }
			},
			'clusters'
		);

		map.addLayer(
			{
				id: 'neighborhood-outline',
				type: 'line',
				source: 'neighborhoods',
				paint: {
					'line-color': '#d4a574',
					'line-width': 2,
					'line-opacity': 0.65
				},
				layout: { visibility: 'none' }
			},
			'clusters'
		);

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
		clusterRenderSeq++;
		clusterMarkers.forEach((m) => m.remove());
		clusterMarkers = [];
	}

	function renderClusterThumbnails() {
		clearClusterMarkers();
		if (!map || !map.getSource(sourceId)) return;

		const renderSeq = clusterRenderSeq;
		const features = map.queryRenderedFeatures({ layers: ['clusters'] });
		const source = map.getSource(sourceId);
		const missingOnly = getMissingOnly();
		const isMobile = getIsMobile();

		for (const feature of features) {
			const clusterId = feature.properties.cluster_id;
			const count = feature.properties.point_count;
			const [lng, lat] = feature.geometry.coordinates;

			source.getClusterLeaves(clusterId, 1, 0, (err, leaves) => {
				if (renderSeq !== clusterRenderSeq) return;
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
					img.style.cssText =
						'width: 100%; height: 100%; border-radius: 50%; object-fit: cover; border: 3px solid #d4a574; box-shadow: 0 2px 6px rgba(0,0,0,0.3);';
					img.onerror = () => {
						el.style.cssText += 'background: #d4a574; border-radius: 50%;';
						img.remove();
					};
					el.appendChild(img);
				} else {
					el.style.cssText +=
						'background: #374151; border-radius: 50%; border: 3px solid #6b7280; box-shadow: 0 2px 6px rgba(0,0,0,0.3); display: flex; align-items: center; justify-content: center;';
					el.innerHTML += CAMERA_OFF_SVG(clusterSize * 0.45);
				}

				const badge = document.createElement('div');
				badge.textContent = count > 999 ? '999+' : count;
				badge.style.cssText = `position: absolute; top: -4px; right: -4px; background: ${imageUrl ? '#d4a574' : '#6b7280'}; color: white; border-radius: 999px; font-size: 11px; font-weight: bold; padding: 2px 6px; min-width: 20px; text-align: center; box-shadow: 0 1px 3px rgba(0,0,0,0.3);`;
				el.appendChild(badge);

				el.addEventListener('click', (e) => {
					e.stopPropagation();
					if (getPinDropMode()) return;
					source.getClusterExpansionZoom(clusterId, (zoomErr, zoom) => {
						if (zoomErr) return;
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
		if (!map || !map.getSource(sourceId)) return;

		const features = map.queryRenderedFeatures({ layers: ['unclustered-point'] });
		const missingOnly = getMissingOnly();
		const isMobile = getIsMobile();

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
					onBrokenImage(props.id);
				};
			} else {
				const iconSize = Math.round(thumbSize * 0.4);
				el.style.cssText = `
					width: ${thumbSize}px; height: ${thumbSize}px; border-radius: 50%;
					border: 3px solid #6b7280; box-shadow: 0 2px 6px rgba(0,0,0,0.3);
					cursor: pointer; background: #374151;
					display: flex; align-items: center; justify-content: center;
				`;
				el.innerHTML = CAMERA_OFF_SVG(iconSize);
			}

			el.addEventListener('click', (e) => {
				e.stopPropagation();
				if (getPinDropMode()) return;
				onSelectMural(props.id);
			});

			marker = new mapboxgl.Marker({ element: el }).setLngLat([lng, lat]).addTo(map);
			thumbnailMarkers.push(marker);
		}
	}

	function render() {
		renderThumbnails();
		renderClusterThumbnails();
	}

	function setMurals(murals) {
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

		const source = map.getSource(sourceId);
		if (source) {
			source.setData(geojson);
			map.once('idle', render);
		}
	}

	function setNeighborhoodBoundaries(geojson) {
		const source = map.getSource('neighborhoods');
		if (source) source.setData(geojson);
	}

	function setBoundariesVisible(visible) {
		const vis = visible ? 'visible' : 'none';
		for (const layerId of ['neighborhood-fill', 'neighborhood-outline', 'neighborhood-label']) {
			if (map.getLayer(layerId)) {
				map.setLayoutProperty(layerId, 'visibility', vis);
			}
		}
	}

	function clearAll() {
		clearThumbnails();
		clearClusterMarkers();
	}

	return {
		setupSource,
		setMurals,
		setNeighborhoodBoundaries,
		setBoundariesVisible,
		render,
		clearAll
	};
}
