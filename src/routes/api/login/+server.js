// GET /api/login — check auth status; POST /api/login — authenticate with admin password
import { json } from '@sveltejs/kit';
import { ADMIN_PASSWORD } from '$env/static/private';
import { createSession, isAdmin, isSecureRequest } from '$lib/auth.js';
import { verifyPassword } from '$lib/session.js';

export async function GET({ cookies }) {
	return json({ authenticated: isAdmin(cookies) });
}

export async function POST({ request, cookies, url }) {
	let body;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Invalid JSON payload' }, { status: 400 });
	}

	if (!verifyPassword(body?.password, ADMIN_PASSWORD)) {
		return json({ error: 'Invalid password' }, { status: 401 });
	}

	createSession(cookies, { secure: isSecureRequest(url, request) });
	return json({ authenticated: true });
}
