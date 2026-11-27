// GET /api/health — lightweight liveness & database connectivity check for UptimeRobot and post-deploy verification
import { json } from '@sveltejs/kit';
import { query } from '$lib/db.js';

export async function GET() {
	try {
		await query('SELECT 1');
		return json(
			{
				status: 'ok',
				db: 'connected',
				uptime_s: Math.floor(process.uptime())
			},
			{
				headers: { 'Cache-Control': 'no-store' }
			}
		);
	} catch (err) {
		console.error('Health check DB error:', err);
		return json(
			{
				status: 'error',
				db: 'disconnected'
			},
			{
				status: 503,
				headers: { 'Cache-Control': 'no-store' }
			}
		);
	}
}
