<!-- Mural lightbox — desktop centered overlay with arrows, mobile bottom sheet, auto-tag pills, and visually similar murals -->
<script>
	import BottomSheet from './BottomSheet.svelte';
	import { cloudinaryUrl } from './cloudinary.js';
	import { buildMapUrl } from './url-state.js';
	import { MURAL_TAG_MAP } from './vision-config.js';

	let {
		mural,
		murals = [],
		index = 0,
		isLoggedIn = false,
		editing = false,
		editName = $bindable(''),
		editAddress = $bindable(''),
		editArtist = $bindable(''),
		editNeighborhood = $bindable(''),
		editStatus = $bindable(''),
		saving = false,
		onnavigate = () => {},
		onclose = () => {},
		onflag = () => {},
		onstartedit = () => {},
		oncanceledit = () => {},
		onsaveedit = () => {},
		onselectsimilar = () => {},
		onselecttag = () => {},
		isMobile = false
	} = $props();

	// Visually similar murals state
	let similarMurals = $state([]);
	let loadingSimilar = $state(false);
	let shareCopied = $state(false);
	let shareResetTimer;

	$effect(() => {
		const id = mural?.id;
		shareCopied = false;
		clearTimeout(shareResetTimer);
		if (!id) {
			similarMurals = [];
			loadingSimilar = false;
			return;
		}

		const controller = new AbortController();
		loadingSimilar = true;
		similarMurals = [];

		fetch(`/api/murals/${id}/similar?limit=8`, { signal: controller.signal })
			.then((res) => (res.ok ? res.json() : { results: [] }))
			.then((data) => {
				similarMurals = data.results || [];
			})
			.catch((err) => {
				if (err.name !== 'AbortError') {
					console.error('Failed to load similar murals:', err);
				}
			})
			.finally(() => {
				if (!controller.signal.aborted) {
					loadingSimilar = false;
				}
			});

		return () => controller.abort();
	});

	function formatTagLabel(tagId) {
		return MURAL_TAG_MAP[tagId]?.label || tagId;
	}

	function formatDistance(meters) {
		if (meters == null || !Number.isFinite(meters)) return '';
		if (meters < 1000) return `${Math.round(meters)}m`;
		return `${(meters / 1609.34).toFixed(1)} mi`;
	}

	async function shareMural() {
		if (!mural?.id || typeof window === 'undefined') return;
		const url = buildMapUrl(`${window.location.origin}${window.location.pathname}`, {
			muralId: mural.id,
			absolute: true
		});
		const title = mural.name || mural.title || mural.address || 'Detroit Mural';

		if (isMobile && typeof navigator !== 'undefined' && navigator.share) {
			try {
				await navigator.share({ title, url });
				return;
			} catch (err) {
				if (err?.name === 'AbortError') return;
			}
		}

		try {
			await navigator.clipboard.writeText(url);
			shareCopied = true;
			clearTimeout(shareResetTimer);
			shareResetTimer = setTimeout(() => {
				shareCopied = false;
			}, 2000);
		} catch (err) {
			console.error('Failed to copy share link:', err);
		}
	}

	// Swipe tracking for mobile image navigation
	let touchStartX = 0;
	let touchStartY = 0;

	function onImageTouchStart(e) {
		touchStartX = e.touches[0].clientX;
		touchStartY = e.touches[0].clientY;
	}

	function onImageTouchEnd(e) {
		const deltaX = e.changedTouches[0].clientX - touchStartX;
		const deltaY = e.changedTouches[0].clientY - touchStartY;
		if (Math.abs(deltaX) > 50 && Math.abs(deltaX) > Math.abs(deltaY)) {
			onnavigate(deltaX > 0 ? -1 : 1);
		}
	}
</script>

{#if mural}
	<!-- Desktop lightbox -->
	<div
		role="dialog"
		aria-modal="true"
		aria-label={mural.name || mural.title || 'Mural details'}
		class="fixed inset-0 z-50 items-center justify-center p-4 overflow-y-auto {isMobile ? 'hidden' : 'flex'}"
	>
		<!-- Backdrop dismiss button -->
		<button
			type="button"
			tabindex="-1"
			aria-label="Close lightbox"
			onclick={onclose}
			class="fixed inset-0 bg-black/70 backdrop-blur-xs border-0 cursor-default"
		></button>

		<!-- Left arrow -->
		<div class="fixed left-4 top-1/2 -translate-y-1/2 z-10">
			<button
				type="button"
				aria-label="Previous mural"
				onclick={() => onnavigate(-1)}
				class="w-12 h-12 bg-black/60 hover:bg-black/80 text-white rounded-full flex items-center justify-center text-2xl cursor-pointer transition-colors"
			>
				&#8249;
			</button>
		</div>

		<div class="relative z-10 max-w-4xl w-full max-h-[92vh] mx-16 my-auto flex flex-col items-center overflow-y-auto">
			<div class="relative inline-block">
				<img
					src={cloudinaryUrl(mural.image_url, { width: 1200, crop: null })}
					alt={mural.name || mural.title || 'Mural'}
					class="max-w-full max-h-[60vh] object-contain rounded-lg shadow-2xl"
				/>
				<button
					type="button"
					aria-label="Close lightbox"
					onclick={onclose}
					class="absolute -top-3 -right-3 w-8 h-8 bg-white/90 rounded-full flex items-center justify-center text-gray-800 text-lg font-bold hover:bg-white shadow-lg cursor-pointer"
				>
					&times;
				</button>
			</div>

			{#if editing}
				<div class="mt-3 w-72 mx-auto">
					<input type="text" placeholder="Mural name" bind:value={editName}
						class="w-full px-3 py-1.5 rounded-lg bg-white/15 border border-white/30 text-white text-sm mb-2 focus:outline-none focus:border-white/60 placeholder:text-white/40" />
					<input type="text" placeholder="Artist" bind:value={editArtist}
						class="w-full px-3 py-1.5 rounded-lg bg-white/15 border border-white/30 text-white text-sm mb-2 focus:outline-none focus:border-white/60 placeholder:text-white/40" />
					<input type="text" placeholder="Address" bind:value={editAddress}
						class="w-full px-3 py-1.5 rounded-lg bg-white/15 border border-white/30 text-white text-sm mb-2 focus:outline-none focus:border-white/60 placeholder:text-white/40" />
					<input type="text" placeholder="Neighborhood" bind:value={editNeighborhood}
						class="w-full px-3 py-1.5 rounded-lg bg-white/15 border border-white/30 text-white text-sm mb-2 focus:outline-none focus:border-white/60 placeholder:text-white/40" />
					<select bind:value={editStatus}
						class="w-full px-3 py-1.5 rounded-lg bg-white/15 border border-white/30 text-white text-sm mb-3 focus:outline-none focus:border-white/60">
						<option value="approved" class="text-gray-800">Approved</option>
						<option value="pending" class="text-gray-800">Pending</option>
						<option value="rejected" class="text-gray-800">Rejected</option>
					</select>
					<div class="flex gap-2 justify-center">
						<button type="button" onclick={oncanceledit}
							class="px-4 py-1.5 text-sm rounded-lg bg-white/20 text-white/80 hover:bg-white/30 cursor-pointer transition-colors">Cancel</button>
						<button type="button" onclick={onsaveedit} disabled={saving}
							class="px-4 py-1.5 text-sm rounded-lg bg-blue-500 text-white hover:bg-blue-600 cursor-pointer transition-colors">
							{saving ? 'Saving...' : 'Save'}
						</button>
					</div>
				</div>
			{:else}
				<div class="mt-3 text-center">
					{#if mural.name || mural.title}
						<p class="text-white text-lg font-semibold drop-shadow-lg">{mural.name || mural.title}</p>
					{/if}
					{#if mural.artist}
						<p class="text-white/80 text-sm drop-shadow-lg">{mural.artist}</p>
					{/if}
					{#if mural.address}
						<p class="text-white/80 text-sm drop-shadow-lg">{mural.address}</p>
					{/if}
					{#if mural.neighborhood}
						<p class="text-white/60 text-sm drop-shadow-lg">{mural.neighborhood}</p>
					{/if}

					<!-- Auto-generated style/theme tags -->
					{#if mural.tags?.length}
						<div class="mt-2 flex flex-wrap justify-center gap-1.5">
							{#each mural.tags as tagId (tagId)}
								<button
									type="button"
									onclick={(e) => { e.stopPropagation(); onselecttag(tagId); }}
									class="px-2.5 py-0.5 rounded-full text-xs font-medium bg-[#d4a574]/25 border border-[#d4a574]/60 text-[#f6dec1] hover:bg-[#d4a574]/45 transition-colors cursor-pointer"
									title="Filter map by {formatTagLabel(tagId)}"
								>
									{formatTagLabel(tagId)}
								</button>
							{/each}
						</div>
					{/if}

					{#if mural.created_at}
						<p class="text-white/40 text-xs mt-1.5">Submitted {new Date(mural.created_at).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</p>
					{/if}
					<p class="text-white/40 text-xs mt-0.5">{index + 1} / {murals.length}</p>
				</div>

				<div class="mt-2.5 flex justify-center gap-2">
					<button
						type="button"
						onclick={(e) => { e.stopPropagation(); shareMural(); }}
						class="px-4 py-1.5 text-sm rounded-lg transition-colors cursor-pointer {shareCopied ? 'bg-green-500/80 text-white' : 'bg-white/20 text-white/85 hover:bg-white/30'}"
					>
						{shareCopied ? 'Link copied!' : 'Share'}
					</button>
					{#if isLoggedIn}
						<button
							type="button"
							onclick={(e) => { e.stopPropagation(); onstartedit(); }}
							class="px-4 py-1.5 text-sm rounded-lg bg-white/20 text-white/85 hover:bg-white/30 cursor-pointer transition-colors">Edit</button>
					{/if}
					<button
						type="button"
						onclick={(e) => { e.stopPropagation(); onflag(); }}
						class="px-4 py-1.5 text-sm rounded-lg transition-colors cursor-pointer {mural.flag_count > 0 ? 'bg-red-500/80 text-white' : 'bg-white/20 text-white/85 hover:bg-white/30'}">
						{#if mural.flag_count > 0}
							Flagged as removed ({mural.flag_count})
						{:else}
							Flag as removed
						{/if}
					</button>
				</div>

				<!-- Visually similar murals strip -->
				{#if loadingSimilar || similarMurals.length > 0}
					<div class="mt-4 w-full bg-black/45 border border-white/15 rounded-xl p-3">
						<div class="flex items-center justify-between mb-2 px-1">
							<span class="text-white/90 text-xs font-semibold uppercase tracking-wider">Visually Similar Across Detroit</span>
							{#if loadingSimilar}
								<span class="text-white/50 text-xs">Finding matches...</span>
							{/if}
						</div>

						{#if loadingSimilar}
							<div class="flex gap-2.5 overflow-x-auto pb-1">
								{#each Array(6) as _, i (i)}
									<div class="w-24 h-24 shrink-0 rounded-lg bg-white/10 animate-pulse"></div>
								{/each}
							</div>
						{:else}
							<div class="flex gap-2.5 overflow-x-auto pb-1 snap-x snap-mandatory">
								{#each similarMurals as sim (sim.id)}
									<button
										type="button"
										onclick={(e) => { e.stopPropagation(); onselectsimilar(sim); }}
										class="group w-28 shrink-0 snap-start text-left cursor-pointer focus:outline-none"
									>
										<div class="relative w-28 h-24 rounded-lg overflow-hidden bg-white/10 border border-white/15 group-hover:border-[#d4a574] transition-colors">
											<img
												src={cloudinaryUrl(sim.image_url, { width: 224, height: 192, crop: 'fill' })}
												alt={sim.name || sim.title || 'Similar mural'}
												loading="lazy"
												class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
											/>
											{#if sim.similarity != null}
												<span class="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-black/70 text-[#f6dec1] text-[10px] font-semibold">
													{Math.round(sim.similarity * 100)}%
												</span>
											{/if}
										</div>
										<p class="mt-1 text-white/85 text-xs truncate">{sim.neighborhood || sim.address || 'Detroit'}</p>
										{#if sim.distance_m != null}
											<p class="text-white/45 text-[10px] truncate">{formatDistance(sim.distance_m)} away</p>
										{/if}
									</button>
								{/each}
							</div>
						{/if}
					</div>
				{/if}
			{/if}
		</div>

		<!-- Right arrow -->
		<div class="fixed right-4 top-1/2 -translate-y-1/2 z-10">
			<button
				type="button"
				aria-label="Next mural"
				onclick={() => onnavigate(1)}
				class="w-12 h-12 bg-black/60 hover:bg-black/80 text-white rounded-full flex items-center justify-center text-2xl cursor-pointer transition-colors"
			>
				&#8250;
			</button>
		</div>
	</div>

	<!-- Mobile lightbox (bottom sheet) -->
	{#if isMobile}
		<BottomSheet open={true} snapPoints={[65, 95]} initialSnap={0} onclose={onclose}>
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				ontouchstart={onImageTouchStart}
				ontouchend={onImageTouchEnd}
				class="touch-pan-y"
			>
				<img
					src={cloudinaryUrl(mural.image_url, { width: 800, crop: null })}
					alt={mural.name || mural.title || 'Mural'}
					class="w-full max-h-[42vh] object-contain rounded-lg"
				/>
			</div>

			{#if editing}
				<div class="mt-4 space-y-3">
					<input type="text" placeholder="Mural name" bind:value={editName}
						class="w-full px-4 py-3 rounded-lg border border-gray-200 text-sm text-gray-800 focus:outline-none focus:border-blue-400" />
					<input type="text" placeholder="Artist" bind:value={editArtist}
						class="w-full px-4 py-3 rounded-lg border border-gray-200 text-sm text-gray-800 focus:outline-none focus:border-blue-400" />
					<input type="text" placeholder="Address" bind:value={editAddress}
						class="w-full px-4 py-3 rounded-lg border border-gray-200 text-sm text-gray-800 focus:outline-none focus:border-blue-400" />
					<input type="text" placeholder="Neighborhood" bind:value={editNeighborhood}
						class="w-full px-4 py-3 rounded-lg border border-gray-200 text-sm text-gray-800 focus:outline-none focus:border-blue-400" />
					<select bind:value={editStatus}
						class="w-full px-4 py-3 rounded-lg border border-gray-200 text-sm text-gray-800 focus:outline-none focus:border-blue-400">
						<option value="approved">Approved</option>
						<option value="pending">Pending</option>
						<option value="rejected">Rejected</option>
					</select>
					<div class="flex gap-3">
						<button type="button" onclick={oncanceledit}
							class="flex-1 min-h-12 rounded-lg border border-gray-200 text-gray-600 text-sm font-medium cursor-pointer hover:bg-gray-50 transition-colors">Cancel</button>
						<button type="button" onclick={onsaveedit} disabled={saving}
							class="flex-1 min-h-12 rounded-lg bg-blue-500 text-white text-sm font-medium cursor-pointer hover:bg-blue-600 transition-colors">
							{saving ? 'Saving...' : 'Save'}
						</button>
					</div>
				</div>
			{:else}
				<div class="mt-4">
					{#if mural.name || mural.title}
						<p class="text-gray-900 text-base font-semibold">{mural.name || mural.title}</p>
					{/if}
					{#if mural.artist}
						<p class="text-gray-600 text-sm mt-1">{mural.artist}</p>
					{/if}
					{#if mural.address}
						<p class="text-gray-600 text-sm">{mural.address}</p>
					{/if}
					{#if mural.neighborhood}
						<p class="text-gray-400 text-sm">{mural.neighborhood}</p>
					{/if}

					{#if mural.tags?.length}
						<div class="mt-2.5 flex flex-wrap gap-1.5">
							{#each mural.tags as tagId (tagId)}
								<button
									type="button"
									onclick={() => onselecttag(tagId)}
									class="px-2.5 py-1 rounded-full text-xs font-medium bg-[#d4a574]/15 border border-[#d4a574]/40 text-[#8b6334] cursor-pointer"
								>
									{formatTagLabel(tagId)}
								</button>
							{/each}
						</div>
					{/if}

					{#if mural.created_at}
						<p class="text-gray-400 text-xs mt-2">Submitted {new Date(mural.created_at).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</p>
					{/if}
					<p class="text-gray-400 text-xs mt-1">Swipe to navigate &middot; {index + 1} / {murals.length}</p>
				</div>

				<div class="mt-4 flex gap-3">
					<button type="button" onclick={shareMural}
						class="flex-1 min-h-12 rounded-lg text-sm font-medium cursor-pointer transition-colors {shareCopied ? 'bg-green-500 text-white' : 'border border-gray-200 text-gray-700 hover:bg-gray-50'}">
						{shareCopied ? 'Copied!' : 'Share'}
					</button>
					{#if isLoggedIn}
						<button type="button" onclick={onstartedit}
							class="flex-1 min-h-12 rounded-lg border border-gray-200 text-gray-600 text-sm font-medium cursor-pointer hover:bg-gray-50 transition-colors">Edit</button>
					{/if}
					<button type="button" onclick={onflag}
						class="flex-1 min-h-12 rounded-lg text-sm font-medium cursor-pointer transition-colors {mural.flag_count > 0 ? 'bg-red-500 text-white' : 'border border-gray-200 text-gray-600 hover:bg-gray-50'}">
						{#if mural.flag_count > 0}
							Flagged ({mural.flag_count})
						{:else}
							Flag as removed
						{/if}
					</button>
				</div>

				<!-- Visually similar murals on mobile -->
				{#if loadingSimilar || similarMurals.length > 0}
					<div class="mt-5 pt-4 border-t border-gray-100">
						<div class="flex items-center justify-between mb-2">
							<span class="text-gray-700 text-xs font-semibold uppercase tracking-wider">Visually Similar</span>
							{#if loadingSimilar}
								<span class="text-gray-400 text-xs">Loading...</span>
							{/if}
						</div>

						{#if loadingSimilar}
							<div class="flex gap-2.5 overflow-x-auto pb-2">
								{#each Array(4) as _, i (i)}
									<div class="w-24 h-24 shrink-0 rounded-lg bg-gray-100 animate-pulse"></div>
								{/each}
							</div>
						{:else}
							<div class="flex gap-2.5 overflow-x-auto pb-2 snap-x snap-mandatory">
								{#each similarMurals as sim (sim.id)}
									<button
										type="button"
										onclick={() => onselectsimilar(sim)}
										class="w-28 shrink-0 snap-start text-left cursor-pointer"
									>
										<div class="relative w-28 h-24 rounded-lg overflow-hidden bg-gray-100 border border-gray-200">
											<img
												src={cloudinaryUrl(sim.image_url, { width: 224, height: 192, crop: 'fill' })}
												alt={sim.name || sim.title || 'Similar mural'}
												loading="lazy"
												class="w-full h-full object-cover"
											/>
											{#if sim.similarity != null}
												<span class="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[10px] font-semibold">
													{Math.round(sim.similarity * 100)}%
												</span>
											{/if}
										</div>
										<p class="mt-1 text-gray-800 text-xs truncate">{sim.neighborhood || sim.address || 'Detroit'}</p>
										{#if sim.distance_m != null}
											<p class="text-gray-400 text-[10px] truncate">{formatDistance(sim.distance_m)} away</p>
										{/if}
									</button>
								{/each}
							</div>
						{/if}
					</div>
				{/if}
			{/if}
		</BottomSheet>
	{/if}
{/if}
