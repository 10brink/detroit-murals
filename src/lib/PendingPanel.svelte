<!-- PendingPanel — admin sidebar listing pending mural submissions with duplicate warnings, mural confidence badges, and one-click approve/reject -->
<script>
	import { cloudinaryUrl } from './cloudinary.js';
	import { MURAL_TAG_MAP } from './vision-config.js';

	let {
		murals = [],
		onapprove = () => {},
		onreject = () => {},
		onclose = () => {},
		isMobile = false
	} = $props();

	let approving = $state({});
	let rejecting = $state({});

	async function approve(mural) {
		approving[mural.id] = true;
		await onapprove(mural);
		approving[mural.id] = false;
	}

	async function reject(mural) {
		rejecting[mural.id] = true;
		await onreject(mural);
		rejecting[mural.id] = false;
	}

	function muralScoreBadgeClass(score) {
		if (score == null) return 'bg-gray-100 text-gray-500';
		if (score >= 0.7) return 'bg-green-100 text-green-700';
		if (score >= 0.5) return 'bg-amber-100 text-amber-700';
		return 'bg-red-100 text-red-700';
	}

	function formatTagLabel(tagId) {
		return MURAL_TAG_MAP[tagId]?.label || tagId;
	}
</script>

<div class="fixed {isMobile ? 'inset-x-0 bottom-0 top-16' : 'top-0 right-0 w-96 h-full'} z-40 bg-white shadow-2xl flex flex-col">
	<!-- Header -->
	<div class="flex items-center justify-between px-4 py-3 border-b border-gray-100 shrink-0">
		<div>
			<h2 class="text-gray-900 font-semibold text-base">Pending Submissions</h2>
			<p class="text-gray-400 text-xs mt-0.5">{murals.length} awaiting review</p>
		</div>
		<button
			type="button"
			aria-label="Close pending panel"
			onclick={onclose}
			class="w-8 h-8 flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer text-xl"
		>
			&times;
		</button>
	</div>

	<!-- List -->
	<div class="flex-1 overflow-y-auto">
		{#if murals.length === 0}
			<div class="flex flex-col items-center justify-center h-full text-gray-400 gap-2 px-6 text-center">
				<svg xmlns="http://www.w3.org/2000/svg" class="w-10 h-10 opacity-30" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5">
					<path stroke-linecap="round" stroke-linejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
				</svg>
				<p class="text-sm">All caught up!</p>
			</div>
		{:else}
			{#each murals as mural (mural.id)}
				<div class="px-4 py-3 border-b border-gray-100 hover:bg-gray-50 transition-colors space-y-2">
					<div class="flex gap-3">
						<!-- Thumbnail -->
						<div class="w-16 h-16 shrink-0 rounded-lg overflow-hidden bg-gray-100">
							{#if mural.image_url}
								<img
									src={cloudinaryUrl(mural.image_url, { width: 128, height: 128, crop: 'fill' })}
									alt="Pending mural"
									class="w-full h-full object-cover"
								/>
							{:else}
								<div class="w-full h-full flex items-center justify-center text-gray-300 text-2xl">?</div>
							{/if}
						</div>

						<!-- Info + badges -->
						<div class="flex-1 min-w-0">
							<p class="text-gray-800 text-sm font-medium truncate">{mural.address || 'No address'}</p>
							{#if mural.artist}
								<p class="text-gray-500 text-xs truncate">{mural.artist}</p>
							{/if}
							{#if mural.neighborhood}
								<p class="text-gray-400 text-xs truncate">{mural.neighborhood}</p>
							{/if}

							<!-- Vision screening signals -->
							<div class="flex flex-wrap gap-1 mt-1.5">
								{#if mural.mural_score != null}
									<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold {muralScoreBadgeClass(mural.mural_score)}">
										Mural {Math.round(mural.mural_score * 100)}%
									</span>
								{/if}
								{#if mural.duplicate_of}
									<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800">
										Dup {mural.duplicate_score != null ? `${Math.round(mural.duplicate_score * 100)}%` : ''}{mural.duplicate_distance_m != null ? ` · ${Math.round(mural.duplicate_distance_m)}m` : ''}
									</span>
								{/if}
								{#if mural.tags?.length}
									{#each mural.tags as tagId (tagId)}
										<span class="px-1.5 py-0.5 rounded text-[10px] bg-gray-100 text-gray-600">
											{formatTagLabel(tagId)}
										</span>
									{/each}
								{/if}
							</div>

							{#if mural.created_at}
								<p class="text-gray-300 text-xs mt-1">{new Date(mural.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</p>
							{/if}
						</div>
					</div>

					<!-- Side-by-side duplicate preview for admin -->
					{#if mural.duplicate_of}
						<div class="flex items-center gap-2 p-2 rounded-lg bg-amber-50 border border-amber-200/80 text-xs">
							{#if mural.duplicate_image_url}
								<img
									src={cloudinaryUrl(mural.duplicate_image_url, { width: 80, height: 80, crop: 'fill' })}
									alt="Possible existing duplicate"
									class="w-10 h-10 rounded object-cover shrink-0 border border-amber-200"
								/>
							{/if}
							<div class="min-w-0 flex-1">
								<p class="text-amber-900 font-medium truncate">
									Matches #{mural.duplicate_of}: {mural.duplicate_name || mural.duplicate_title || mural.duplicate_address || 'Existing mural'}
								</p>
								<p class="text-amber-700 text-[11px]">
									{mural.duplicate_score != null ? `${Math.round(mural.duplicate_score * 100)}% visual similarity` : 'Visual match'}{#if mural.duplicate_distance_m != null} &middot; {Math.round(mural.duplicate_distance_m)}m away{/if}
								</p>
							</div>
						</div>
					{/if}

					<!-- Actions -->
					<div class="flex gap-1.5">
						<button
							type="button"
							onclick={() => approve(mural)}
							disabled={approving[mural.id] || rejecting[mural.id]}
							class="px-3 py-1 text-xs font-medium rounded-md bg-green-500 text-white hover:bg-green-600 cursor-pointer transition-colors disabled:opacity-50"
						>
							{approving[mural.id] ? '...' : 'Approve'}
						</button>
						<button
							type="button"
							onclick={() => reject(mural)}
							disabled={approving[mural.id] || rejecting[mural.id]}
							class="px-3 py-1 text-xs font-medium rounded-md bg-red-100 text-red-600 hover:bg-red-200 cursor-pointer transition-colors disabled:opacity-50"
						>
							{rejecting[mural.id] ? '...' : 'Reject'}
						</button>
					</div>
				</div>
			{/each}
		{/if}
	</div>
</div>
