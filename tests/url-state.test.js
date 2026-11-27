// Automated tests for shareable URL parameter parsing, URL serialization, and Open Graph metadata
import test from 'node:test';
import assert from 'node:assert/strict';
import {
	buildMapUrl,
	buildShareMetadata,
	parseMapUrlParams
} from '../src/lib/url-state.js';

test('parseMapUrlParams extracts valid mural ID, known tag, neighborhood, and search query', () => {
	const params = new URLSearchParams('mural=42&tag=portrait&neighborhood=Eastern+Market&q=floral+bird');
	assert.deepEqual(parseMapUrlParams(params), {
		muralId: 42,
		tag: 'portrait',
		neighborhood: 'Eastern Market',
		q: 'floral bird'
	});
});

test('parseMapUrlParams rejects invalid mural IDs, unknown tags, and 1-char queries', () => {
	const params = new URLSearchParams('mural=-5&tag=not-a-tag&q=a');
	assert.deepEqual(parseMapUrlParams(params), {
		muralId: null,
		tag: '',
		neighborhood: '',
		q: ''
	});

	assert.equal(parseMapUrlParams(new URLSearchParams('mural=12abc')).muralId, null);
	assert.equal(parseMapUrlParams(new URLSearchParams('mural=0')).muralId, null);
});

test('buildMapUrl sets and clears map params while preserving unrelated params', () => {
	const url = buildMapUrl('https://detroitmurals.org/?utm_source=ig&mural=10', {
		muralId: 99,
		tag: 'floral',
		neighborhood: 'Eastern Market',
		q: 'roses'
	});
	assert.equal(url, '/?utm_source=ig&mural=99&tag=floral&neighborhood=Eastern+Market&q=roses');

	const cleared = buildMapUrl('https://detroitmurals.org/?mural=99&tag=floral&neighborhood=Eastern+Market&q=roses', {
		muralId: null,
		tag: '',
		neighborhood: '',
		q: ''
	});
	assert.equal(cleared, '/');

	const absolute = buildMapUrl('https://detroitmurals.org/', {
		muralId: 42,
		absolute: true
	});
	assert.equal(absolute, 'https://detroitmurals.org/?mural=42');
});

test('buildShareMetadata builds default metadata when no mural is active', () => {
	const meta = buildShareMetadata(null, 'https://detroitmurals.org');
	assert.equal(meta.title, 'Detroit Mural Map');
	assert.equal(meta.imageUrl, '');
	assert.equal(meta.url, 'https://detroitmurals.org/');
});

test('buildShareMetadata builds Open Graph title, description, and Cloudinary preview for a mural', () => {
	const meta = buildShareMetadata(
		{
			id: 42,
			name: 'Eastern Market Phoenix',
			artist: 'Ouizi',
			address: '2934 Russell St',
			neighborhood: 'Eastern Market',
			image_url: 'https://res.cloudinary.com/demo/image/upload/v1/detroit-murals/phoenix.jpg'
		},
		'https://detroitmurals.org/'
	);

	assert.equal(meta.title, 'Eastern Market Phoenix — Detroit Mural Map');
	assert.match(meta.description, /by Ouizi/);
	assert.match(meta.description, /Eastern Market/);
	assert.equal(
		meta.imageUrl,
		'https://res.cloudinary.com/demo/image/upload/c_fill,w_1200,h_630,q_auto,f_auto/v1/detroit-murals/phoenix.jpg'
	);
	assert.equal(meta.url, 'https://detroitmurals.org/?mural=42');
});
