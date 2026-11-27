<!-- MapControls — desktop top-left toolbar, mobile search/tag bar, mobile bottom bar, and overflow menu sheet -->
<script>
	import BottomSheet from './BottomSheet.svelte';
	import { MURAL_TAG_MAP } from './vision-config.js';

	let {
		searchInput = $bindable(''),
		activeSearchQuery = '',
		searching = false,
		searchError = '',
		availableTags = [],
		selectedTag = '',
		areas = [],
		selectedArea = '',
		showBoundaries = false,
		missingOnly = false,
		pinDropMode = false,
		isLoggedIn = false,
		viewingPending = false,
		resultCount = 0,
		isMobile = false,
		onsearch = () => {},
		onclearsearch = () => {},
		ontoggletag = () => {},
		onselectarea = () => {},
		ontoggleboundaries = () => {},
		ontogglemissing = () => {},
		onenterpindrop = () => {},
		oncancelpindrop = () => {},
		ontogglepending = () => {},
		onopenlogin = () => {},
		onlogout = () => {}
	} = $props();

	let mobileMenuSheet = $state(false);
	let mobileAreaSheet = $state(false);
</script>

<!-- Desktop controls (top-left) -->
<div class="hidden md:flex flex-col absolute top-4 left-4 z-10 gap-2 max-w-[calc(100vw-8rem)]">
	<div class="flex items-center gap-2 flex-wrap">
		<!-- Multimodal visual search bar (native form submission is IME-safe) -->
		<form onsubmit={onsearch} class="flex items-center bg-white/95 backdrop-blur-sm rounded-lg shadow-lg border border-gray-200 overflow-hidden">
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
					onclick={onclearsearch}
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

		{#if areas.length > 0}
			<label for="desktop-neighborhood-select" class="sr-only">Filter by neighborhood</label>
			<select
				id="desktop-neighborhood-select"
				value={selectedArea}
				onchange={(e) => onselectarea(e.currentTarget.value)}
				class="bg-white/90 backdrop-blur-sm text-gray-800 px-3 py-2 rounded-lg shadow-lg text-sm font-medium border border-gray-200 hover:bg-white cursor-pointer focus:outline-none max-w-48"
			>
				<option value="">All Neighborhoods</option>
				{#each areas as area (area.neighborhood)}
					<option value={area.neighborhood}>{area.neighborhood} ({area.count})</option>
				{/each}
			</select>
		{/if}

		<button
			type="button"
			onclick={ontoggleboundaries}
			class="backdrop-blur-sm px-3.5 py-2 rounded-lg shadow-lg text-sm font-medium cursor-pointer transition-colors
				{showBoundaries
					? 'bg-amber-500/90 text-white hover:bg-amber-600'
					: 'bg-white/90 text-gray-800 border border-gray-200 hover:bg-white'}"
		>
			Boundaries
		</button>

		<button
			type="button"
			onclick={ontogglemissing}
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
				onclick={onenterpindrop}
				class="bg-blue-500/90 backdrop-blur-sm text-white px-4 py-2 rounded-lg shadow-lg text-sm font-medium cursor-pointer hover:bg-blue-600 transition-colors"
			>
				+ Add Mural
			</button>
		{:else}
			<button
				type="button"
				onclick={oncancelpindrop}
				class="bg-red-500/90 backdrop-blur-sm text-white px-4 py-2 rounded-lg shadow-lg text-sm font-medium cursor-pointer hover:bg-red-600 transition-colors"
			>
				Cancel
			</button>
		{/if}

		{#if isLoggedIn}
			<button
				type="button"
				onclick={ontogglepending}
				class="backdrop-blur-sm px-4 py-2 rounded-lg shadow-lg text-sm font-medium cursor-pointer transition-colors
					{viewingPending ? 'bg-orange-500/90 text-white hover:bg-orange-600' : 'bg-white/90 text-gray-800 border border-gray-200 hover:bg-white'}"
			>
				{viewingPending ? 'Exit Pending' : 'Pending'}
			</button>
			<button
				type="button"
				onclick={onlogout}
				class="bg-white/90 backdrop-blur-sm text-gray-500 px-3 py-2 rounded-lg shadow-lg text-sm cursor-pointer hover:bg-white border border-gray-200 transition-colors"
			>
				Logout
			</button>
		{:else}
			<button
				type="button"
				onclick={onopenlogin}
				class="bg-white/90 backdrop-blur-sm text-gray-400 w-9 h-9 rounded-lg shadow-lg text-sm cursor-pointer hover:bg-white border border-gray-200 transition-colors flex items-center justify-center"
				title="Admin login"
				aria-label="Admin login"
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
					onclick={() => ontoggletag(tag.id)}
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
			<span>Showing {resultCount} visual match{resultCount === 1 ? '' : 'es'} for "{activeSearchQuery}"{#if selectedTag} in {MURAL_TAG_MAP[selectedTag]?.label || selectedTag}{/if}</span>
			<button
				type="button"
				onclick={onclearsearch}
				class="underline text-[#f6dec1] hover:text-white cursor-pointer"
			>
				Clear
			</button>
		</div>
	{/if}
</div>

<!-- Mobile top search & tag bar -->
<div class="md:hidden fixed top-3 inset-x-3 z-10 flex flex-col gap-2">
	<form onsubmit={onsearch} class="flex items-center bg-white/95 backdrop-blur-sm rounded-xl shadow-lg border border-gray-200 overflow-hidden">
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
				onclick={onclearsearch}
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
					onclick={() => ontoggletag(tag.id)}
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
			<span>{resultCount} matches for "{activeSearchQuery}"</span>
			<button type="button" onclick={onclearsearch} class="underline text-[#f6dec1]">Clear</button>
		</div>
	{/if}
</div>

<!-- Mobile controls (bottom bar) -->
{#if !pinDropMode || !isMobile}
	<div class="md:hidden fixed bottom-0 inset-x-0 z-10 bg-white/95 backdrop-blur-sm border-t border-gray-200 px-3 py-2 flex gap-2 safe-area-pb">
		<button
			type="button"
			onclick={() => { mobileAreaSheet = true; }}
			class="min-h-12 px-3 rounded-lg text-sm font-medium cursor-pointer transition-colors max-w-36 truncate
				{selectedArea
					? 'bg-[#d4a574] text-white'
					: 'bg-gray-100 text-gray-700'}"
			title="Filter by neighborhood"
		>
			{selectedArea || 'Areas'}
		</button>

		{#if !pinDropMode}
			<button
				type="button"
				onclick={onenterpindrop}
				class="flex-1 min-h-12 bg-blue-500 text-white rounded-lg text-sm font-medium cursor-pointer hover:bg-blue-600 transition-colors"
			>
				+ Add Mural
			</button>
		{:else}
			<button
				type="button"
				onclick={oncancelpindrop}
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

<!-- Mobile neighborhood picker sheet -->
{#if mobileAreaSheet}
	<BottomSheet open={true} snapPoints={[55, 85]} initialSnap={0} onclose={() => { mobileAreaSheet = false; }}>
		<h3 class="text-gray-800 font-semibold text-base mb-3 px-2">Neighborhoods</h3>
		<div class="space-y-1">
			<button
				type="button"
				onclick={() => { onselectarea(''); mobileAreaSheet = false; }}
				class="w-full min-h-12 text-left px-4 rounded-lg text-base transition-colors
					{selectedArea === '' ? 'font-semibold bg-gray-100 text-gray-900' : 'text-gray-800 hover:bg-gray-100'}"
			>
				All Neighborhoods
			</button>
			{#each areas as area (area.neighborhood)}
				<button
					type="button"
					onclick={() => { onselectarea(area.neighborhood); mobileAreaSheet = false; }}
					class="w-full min-h-12 text-left px-4 rounded-lg text-base transition-colors flex items-center justify-between
						{selectedArea === area.neighborhood ? 'font-semibold bg-[#d4a574]/15 text-[#8b6334]' : 'text-gray-800 hover:bg-gray-100'}"
				>
					<span class="truncate">{area.neighborhood}</span>
					<span class="text-gray-400 text-sm ml-2">({area.count})</span>
				</button>
			{/each}
		</div>
	</BottomSheet>
{/if}

<!-- Mobile overflow menu sheet -->
{#if mobileMenuSheet}
	<BottomSheet open={true} snapPoints={[45]} initialSnap={0} onclose={() => { mobileMenuSheet = false; }}>
		<div class="space-y-2">
			<button
				type="button"
				onclick={() => { ontoggleboundaries(); mobileMenuSheet = false; }}
				class="w-full min-h-12 text-left px-4 rounded-lg text-base transition-colors
					{showBoundaries ? 'text-amber-600 font-semibold hover:bg-gray-100' : 'text-gray-800 hover:bg-gray-100'}"
			>
				{showBoundaries ? 'Hide Neighborhood Boundaries' : 'Show Neighborhood Boundaries'}
			</button>
			<button
				type="button"
				onclick={() => { ontogglemissing(); mobileMenuSheet = false; }}
				class="w-full min-h-12 text-left px-4 rounded-lg text-base transition-colors
					{missingOnly ? 'text-[#d4a574] font-semibold hover:bg-gray-100' : 'text-gray-800 hover:bg-gray-100'}"
			>
				{missingOnly ? 'Show All Murals' : 'Show Missing Photos'}
			</button>
			{#if isLoggedIn}
				<button
					type="button"
					onclick={() => { ontogglepending(); mobileMenuSheet = false; }}
					class="w-full min-h-12 text-left px-4 rounded-lg text-base text-gray-800 hover:bg-gray-100 transition-colors"
				>
					{viewingPending ? 'Exit Pending' : 'View Pending'}
				</button>
				<button
					type="button"
					onclick={() => { onlogout(); mobileMenuSheet = false; }}
					class="w-full min-h-12 text-left px-4 rounded-lg text-base text-red-500 hover:bg-gray-100 transition-colors"
				>
					Logout
				</button>
			{:else}
				<button
					type="button"
					onclick={() => { onopenlogin(); mobileMenuSheet = false; }}
					class="w-full min-h-12 text-left px-4 rounded-lg text-base text-gray-800 hover:bg-gray-100 transition-colors"
				>
					Admin Login
				</button>
			{/if}
		</div>
	</BottomSheet>
{/if}
