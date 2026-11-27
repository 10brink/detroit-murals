<!-- AdminLoginModal — accessible modal dialog for authenticating into admin moderation mode -->
<script>
	let {
		open = false,
		onsuccess = () => {},
		onclose = () => {}
	} = $props();

	let password = $state('');
	let error = $state('');
	let submitting = $state(false);

	function close() {
		password = '';
		error = '';
		onclose();
	}

	async function handleSubmit(e) {
		e.preventDefault();
		error = '';
		submitting = true;
		try {
			const res = await fetch('/api/login', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ password })
			});
			if (res.ok) {
				password = '';
				error = '';
				onsuccess();
			} else {
				error = 'Invalid password';
			}
		} catch {
			error = 'Connection error';
		} finally {
			submitting = false;
		}
	}
</script>

{#if open}
	<div
		role="dialog"
		aria-modal="true"
		aria-labelledby="admin-login-title"
		class="fixed inset-0 z-50 flex items-center justify-center"
	>
		<button
			type="button"
			tabindex="-1"
			aria-label="Close login dialog"
			onclick={close}
			class="fixed inset-0 bg-black/50 border-0 cursor-default"
		></button>

		<form
			onsubmit={handleSubmit}
			class="relative z-10 bg-white rounded-xl shadow-2xl p-6 w-[calc(100%-2rem)] md:w-72 max-w-sm mx-4"
		>
			<h3 id="admin-login-title" class="text-gray-800 font-semibold text-base mb-4">Admin Login</h3>
			<label for="admin-password" class="sr-only">Admin Password</label>
			<input
				id="admin-password"
				type="password"
				placeholder="Password"
				bind:value={password}
				class="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm text-gray-800 mb-3 focus:outline-none focus:border-blue-400"
			/>
			{#if error}
				<p class="text-red-500 text-xs mb-3">{error}</p>
			{/if}
			<div class="flex gap-2">
				<button
					type="button"
					onclick={close}
					class="flex-1 px-4 py-2 rounded-lg border border-gray-200 text-gray-600 text-sm font-medium cursor-pointer hover:bg-gray-50 transition-colors"
				>
					Cancel
				</button>
				<button
					type="submit"
					disabled={submitting}
					class="flex-1 px-4 py-2 rounded-lg bg-blue-500 text-white text-sm font-medium cursor-pointer hover:bg-blue-600 transition-colors disabled:opacity-60"
				>
					{submitting ? '...' : 'Login'}
				</button>
			</div>
		</form>
	</div>
{/if}
