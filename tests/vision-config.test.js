// Automated tests for vision configuration helpers — pgvector formatting, auto-tag selection, and submission screening verdicts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
	computeMuralScore,
	dotProduct,
	evaluateSubmissionScreening,
	l2Normalize,
	selectAutoTags,
	toPgVector
} from '../src/lib/vision-config.js';

test('toPgVector formats numeric vectors into pgvector literal syntax', () => {
	assert.equal(toPgVector([0.5, -0.25, 0]), '[0.500000,-0.250000,0.000000]');
	assert.throws(() => toPgVector([]), /non-empty/);
	assert.throws(() => toPgVector([1, Number.NaN]), /Invalid vector component/);
});

test('l2Normalize produces a unit-length vector', () => {
	const v = l2Normalize([3, 4]);
	assert.ok(Math.abs(v[0] - 0.6) < 1e-6);
	assert.ok(Math.abs(v[1] - 0.8) < 1e-6);
	assert.ok(Math.abs(dotProduct(v, v) - 1) < 1e-6);
});

test('selectAutoTags picks top baseline-calibrated tags and ignores unknown tag IDs', () => {
	const { tags, tagScores } = selectAutoTags({
		portrait: 0.125, // baseline 0.0687 → lift +0.0563
		floral: 0.025,   // baseline -0.0277 → lift +0.0527
		monochrome: 0.08, // baseline 0.0782 → lift +0.0018 (noise, should not fire)
		unknown_tag: 0.99
	});
	assert.deepEqual(tags, ['portrait', 'floral']);
	assert.equal(tagScores.unknown_tag, undefined);
	assert.equal(tagScores.portrait, 0.125);
});

test('computeMuralScore separates mural positives from non-mural negatives', () => {
	const strongMural = computeMuralScore([0.16, 0.14], [0.05, 0.04]);
	const strongSpam = computeMuralScore([0.04, 0.03], [0.16, 0.12]);
	assert.ok(strongMural > 0.9, `expected > 0.9, got ${strongMural}`);
	assert.ok(strongSpam < 0.1, `expected < 0.1, got ${strongSpam}`);
});

test('evaluateSubmissionScreening hard-rejects obvious non-murals', () => {
	const verdict = evaluateSubmissionScreening({ muralScore: 0.12, candidates: [] });
	assert.equal(verdict.rejected, true);
	assert.equal(verdict.status, 'rejected_non_mural');
});

test('evaluateSubmissionScreening flags nearby DINOv2 visual matches as possible duplicates', () => {
	const verdict = evaluateSubmissionScreening({
		muralScore: 0.92,
		candidates: [
			{ id: 42, similarity: 0.78, distance_m: 35, title: 'Eastern Market Mural' },
			{ id: 99, similarity: 0.74, distance_m: 800, title: 'Distant Style Match' }
		]
	});
	assert.equal(verdict.rejected, false);
	assert.equal(verdict.status, 'possible_duplicate');
	assert.equal(verdict.topDuplicate.id, 42);
	assert.equal(verdict.duplicates.length, 1);
});

test('evaluateSubmissionScreening flags global near-exact duplicates even without close GPS', () => {
	const verdict = evaluateSubmissionScreening({
		muralScore: 0.88,
		candidates: [{ id: 7, similarity: 0.91, distance_m: 2500, title: 'Same Photo Reupload' }]
	});
	assert.equal(verdict.rejected, false);
	assert.equal(verdict.status, 'possible_duplicate');
	assert.equal(verdict.topDuplicate.id, 7);
});

test('evaluateSubmissionScreening soft-flags borderline mural confidence', () => {
	const verdict = evaluateSubmissionScreening({ muralScore: 0.38, candidates: [] });
	assert.equal(verdict.rejected, false);
	assert.equal(verdict.status, 'low_confidence_mural');
});
