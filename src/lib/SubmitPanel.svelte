<!-- Mural submission panel — desktop right-side card, mobile bottom sheet, with live duplicate & non-mural screening -->
<script>
	import BottomSheet from './BottomSheet.svelte';
	import { cloudinaryUrl } from './cloudinary.js';
	import { MURAL_TAG_MAP } from './vision-config.js';

	let {
		uploadPreview = '',
		uploadedImageUrl = '',
		uploading = false,
		uploadError = '',
		submitting = false,
		submitError = '',
		screening = null,
		screeningLoading = false,
		pinLocation = null,
		pinDropMode = false,
		locationFromExif = false,
		geocodingLoading = false,
		submitAddress = $bindable(''),
		submitNeighborhood = $bindable(''),
		submitArtist = $bindable(''),
		onaddressinput = () => {},
		onneighborhoodinput = () => {},
		onfileselect = () => {},
		onresetphoto = () => {},
		onsubmit = () => {},
		oncancel = () => {},
		isMobile = false
	} = $props();

	let isBlocked = $derived(Boolean(screening?.rejected));
	let canSubmit = $derived(
		Boolean(uploadedImageUrl) &&
			Boolean(pinLocation) &&
			!uploading &&
			!screeningLoading &&
			!submitting &&
			!isBlocked
	);

	function formatTagLabel(tagId) {
		return MURAL_TAG_MAP[tagId]?.label || tagId;
	}
</script>

{#snippet screeningBanner()}
	{#if screeningLoading}
		<div class="mb-3 px-3 py-2 rounded-lg bg-blue-50 border border-blue-100 text-blue-700 text-xs flex items-center gap-2">
			<span class="inline-block w-2 h-2 rounded-full bg-blue-500 animate-pulse"></span>
			Checking photo for duplicates &amp; style...
		</div>
	{:else if screening?.rejected}
		<div class="mb-3 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs space-y-2">
			<p class="font-semibold">Not detected as a mural</p>
			<p>{screening.reason}</p>
			<button
				type="button"
				onclick={onresetphoto}
				class="px-2.5 py-1 rounded bg-red-600 text-white font-medium hover:bg-red-700 cursor-pointer transition-colors"
			>
				Choose a different photo
			</button>
		</div>
	{:else if screening?.status === 'possible_duplicate' && screening.topDuplicate}
		<div class="mb-3 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-2">
			<p class="font-semibold">Possible duplicate mural</p>
			<div class="flex gap-2 items-center">
				{#if screening.topDuplicate.image_url}
					<img
						src={cloudinaryUrl(screening.topDuplicate.image_url, { width: 96, height: 96, crop: 'fill' })}
						alt="Existing mural"
						class="w-12 h-12 rounded object-cover shrink-0 border border-amber-200"
					/>
				{/if}
				<div class="min-w-0">
					<p class="font-medium truncate">
						{screening.topDuplicate.name || screening.topDuplicate.title || screening.topDuplicate.address || 'Existing mural'}
					</p>
					<p class="text-amber-700">
						{Math.round(screening.topDuplicate.similarity * 100)}% visual match{#if screening.topDuplicate.distance_m != null} &middot; {Math.round(screening.topDuplicate.distance_m)}m away{/if}
					</p>
				</div>
			</div>
			<p class="text-amber-800/80">If this is a different mural or a newer photo, you can still submit for admin review.</p>
		</div>
	{:else if screening?.status === 'low_confidence_mural'}
		<div class="mb-3 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs">
			{screening.reason}
		</div>
	{:else if screening?.tags?.length}
		<div class="mb-3 px-3 py-2 rounded-lg bg-green-50 border border-green-100 text-green-800 text-xs">
			<span class="font-medium">Detected style:</span>
			{screening.tags.map(formatTagLabel).join(' · ')}
		</div>
	{/if}

	{#if submitError}
		<p class="text-red-600 text-xs mb-3">{submitError}</p>
	{/if}
{/snippet}

<!-- Desktop panel -->
<div
	class="absolute top-4 right-16 z-10 w-80 max-h-[calc(100dvh-2rem)] overflow-y-auto bg-white/95 backdrop-blur-sm rounded-xl shadow-2xl border border-gray-200 p-5 {isMobile ? 'hidden' : 'block'}"
>
	<h3 class="text-gray-800 font-semibold text-base mb-4">Add a Mural</h3>

	{#if uploadPreview}
		<div class="relative mb-2">
			<img src={uploadPreview} alt="Preview" class="w-full h-40 object-cover rounded-lg" />
			<button
				type="button"
				onclick={onresetphoto}
				class="absolute top-1.5 right-1.5 px-2 py-0.5 rounded bg-black/65 text-white text-xs hover:bg-black/80 cursor-pointer"
			>
				Change
			</button>
		</div>
		{#if uploading}
			<p class="text-blue-500 text-xs mb-3">Uploading...</p>
		{:else if uploadedImageUrl && !screeningLoading && !screening?.rejected}
			<p class="text-green-600 text-xs mb-2">Uploaded</p>
		{/if}
	{:else}
		<label class="block w-full h-32 border-2 border-dashed border-gray-300 rounded-lg mb-3 cursor-pointer hover:border-blue-400 transition-colors flex items-center justify-center">
			<span class="text-gray-400 text-sm">Click to select photo</span>
			<input type="file" accept="image/jpeg,image/png,image/webp" class="hidden" onchange={onfileselect} />
		</label>
		{#if uploadError}
			<p class="text-red-500 text-xs mb-3">{uploadError}</p>
		{/if}
	{/if}

	{@render screeningBanner()}

	<input type="text" placeholder={geocodingLoading ? 'Looking up address...' : 'Address (optional)'} bind:value={submitAddress} oninput={onaddressinput}
		class="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm text-gray-800 mb-2 focus:outline-none focus:border-blue-400" />
	<input type="text" placeholder={geocodingLoading ? 'Looking up neighborhood...' : 'Neighborhood (optional)'} bind:value={submitNeighborhood} oninput={onneighborhoodinput}
		class="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm text-gray-800 mb-2 focus:outline-none focus:border-blue-400" />
	<input type="text" placeholder="Artist (optional)" bind:value={submitArtist}
		class="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm text-gray-800 mb-4 focus:outline-none focus:border-blue-400" />

	{#if pinLocation}
		<p class="text-xs mb-4 {locationFromExif ? 'text-green-600' : 'text-gray-400'}">
			{locationFromExif ? '📍 Location from photo' : ''}
			{pinLocation.lat.toFixed(5)}, {pinLocation.lng.toFixed(5)}
		</p>
	{:else if pinDropMode}
		<p class="text-amber-500 text-xs mb-4">Click the map to set location</p>
	{/if}

	<div class="flex gap-2">
		<button type="button" onclick={oncancel}
			class="flex-1 px-4 py-2 rounded-lg border border-gray-200 text-gray-600 text-sm font-medium cursor-pointer hover:bg-gray-50 transition-colors">Cancel</button>
		<button type="button" onclick={onsubmit}
			disabled={!canSubmit}
			class="flex-1 px-4 py-2 rounded-lg text-white text-sm font-medium cursor-pointer transition-colors
				{!canSubmit ? 'bg-gray-300 cursor-not-allowed' : screening?.status === 'possible_duplicate' ? 'bg-amber-500 hover:bg-amber-600' : 'bg-blue-500 hover:bg-blue-600'}">
			{#if submitting}Submitting...{:else if screening?.status === 'possible_duplicate'}Submit Anyway{:else}Submit{/if}
		</button>
	</div>
</div>

<!-- Mobile bottom sheet -->
{#if isMobile}
	<BottomSheet open={true} snapPoints={[55, 85]} initialSnap={0} onclose={oncancel}>
		<h3 class="text-gray-800 font-semibold text-lg mb-4">Add a Mural</h3>

		{#if uploadPreview}
			<div class="relative mb-2">
				<img src={uploadPreview} alt="Preview" class="w-full h-44 object-cover rounded-lg" />
				<button
					type="button"
					onclick={onresetphoto}
					class="absolute top-2 right-2 px-2.5 py-1 rounded bg-black/65 text-white text-xs cursor-pointer"
				>
					Change
				</button>
			</div>
			{#if uploading}
				<p class="text-blue-500 text-sm mb-3">Uploading...</p>
			{:else if uploadedImageUrl && !screeningLoading && !screening?.rejected}
				<p class="text-green-600 text-sm mb-2">Uploaded</p>
			{/if}
		{:else}
			<label class="block w-full h-20 border-2 border-dashed border-gray-300 rounded-lg mb-3 cursor-pointer hover:border-blue-400 transition-colors flex items-center justify-center">
				<span class="text-gray-400 text-base">Tap to select photo</span>
				<input type="file" accept="image/jpeg,image/png,image/webp" class="hidden" onchange={onfileselect} />
			</label>
			{#if uploadError}
				<p class="text-red-500 text-sm mb-3">{uploadError}</p>
			{/if}
		{/if}

		{@render screeningBanner()}

		<div class="space-y-3 mb-4">
			<input type="text" placeholder={geocodingLoading ? 'Looking up address...' : 'Address (optional)'} bind:value={submitAddress} oninput={onaddressinput}
				class="w-full px-4 py-3 rounded-lg border border-gray-200 text-base text-gray-800 focus:outline-none focus:border-blue-400" />
			<input type="text" placeholder={geocodingLoading ? 'Looking up neighborhood...' : 'Neighborhood (optional)'} bind:value={submitNeighborhood} oninput={onneighborhoodinput}
				class="w-full px-4 py-3 rounded-lg border border-gray-200 text-base text-gray-800 focus:outline-none focus:border-blue-400" />
			<input type="text" placeholder="Artist (optional)" bind:value={submitArtist}
				class="w-full px-4 py-3 rounded-lg border border-gray-200 text-base text-gray-800 focus:outline-none focus:border-blue-400" />
		</div>

		{#if pinLocation}
			<p class="text-sm mb-4 {locationFromExif ? 'text-green-600' : 'text-gray-400'}">
				{locationFromExif ? '📍 Location from photo' : ''}
				{pinLocation.lat.toFixed(5)}, {pinLocation.lng.toFixed(5)}
			</p>
		{:else if pinDropMode}
			<p class="text-amber-500 text-sm mb-4">Tap the map to set location</p>
		{/if}

		<div class="flex gap-3">
			<button type="button" onclick={oncancel}
				class="flex-1 min-h-12 rounded-lg border border-gray-200 text-gray-600 text-base font-medium cursor-pointer hover:bg-gray-50 transition-colors">Cancel</button>
			<button type="button" onclick={onsubmit}
				disabled={!canSubmit}
				class="flex-1 min-h-12 rounded-lg text-white text-base font-medium cursor-pointer transition-colors
					{!canSubmit ? 'bg-gray-300 cursor-not-allowed' : screening?.status === 'possible_duplicate' ? 'bg-amber-500 hover:bg-amber-600' : 'bg-blue-500 hover:bg-blue-600'}">
				{#if submitting}Submitting...{:else if screening?.status === 'possible_duplicate'}Submit Anyway{:else}Submit{/if}
			</button>
		</div>
	</BottomSheet>
{/if}
