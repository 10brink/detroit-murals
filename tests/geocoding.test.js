// Automated tests for Mapbox v6 reverse geocoding response parsing and error handling
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReverseGeocode, reverseGeocode } from '../src/lib/geocoding.js';

test('parseReverseGeocode extracts street address and neighborhood from Mapbox v6 response', () => {
	const result = parseReverseGeocode({
		features: [
			{
				properties: {
					feature_type: 'address',
					name: '2934 Russell St',
					context: {
						address: { name: '2934 Russell St' },
						neighborhood: { name: 'Eastern Market' },
						place: { name: 'Detroit' }
					}
				}
			}
		]
	});

	assert.deepEqual(result, {
		address: '2934 Russell St',
		neighborhood: 'Eastern Market'
	});
});

test('parseReverseGeocode falls back to street and locality when address/neighborhood are absent', () => {
	const result = parseReverseGeocode({
		features: [
			{
				properties: {
					feature_type: 'street',
					name: 'Gratiot Ave',
					context: {
						locality: { name: 'Downtown' }
					}
				}
			}
		]
	});

	assert.deepEqual(result, {
		address: 'Gratiot Ave',
		neighborhood: 'Downtown'
	});
});

test('parseReverseGeocode handles empty or malformed payloads gracefully', () => {
	assert.deepEqual(parseReverseGeocode(null), { address: '', neighborhood: '' });
	assert.deepEqual(parseReverseGeocode({ features: [] }), { address: '', neighborhood: '' });
});

test('reverseGeocode calls Mapbox v6 endpoint and returns empty strings on HTTP errors', async () => {
	let requestedUrl = '';
	const okResult = await reverseGeocode({
		lng: -83.0405,
		lat: 42.3489,
		token: 'pk.test',
		fetchImpl: async (url) => {
			requestedUrl = url;
			return {
				ok: true,
				json: async () => ({
					features: [
						{
							properties: {
								feature_type: 'address',
								name: '1500 Division St',
								context: { neighborhood: { name: 'Eastern Market' } }
							}
						}
					]
				})
			};
		}
	});

	assert.match(requestedUrl, /^https:\/\/api\.mapbox\.com\/search\/geocode\/v6\/reverse\?/);
	assert.match(requestedUrl, /longitude=-83\.0405/);
	assert.match(requestedUrl, /latitude=42\.3489/);
	assert.deepEqual(okResult, {
		address: '1500 Division St',
		neighborhood: 'Eastern Market'
	});

	const errResult = await reverseGeocode({
		lng: -83.0405,
		lat: 42.3489,
		token: 'pk.test',
		fetchImpl: async () => ({ ok: false, status: 429 })
	});
	assert.deepEqual(errResult, { address: '', neighborhood: '' });
});
