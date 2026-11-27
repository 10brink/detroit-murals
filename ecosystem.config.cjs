// PM2 ecosystem config — manages production & staging SvelteKit adapter-node processes with proxy headers and persistent ONNX cache
const path = require('path');

const defaultCacheDir = path.resolve(__dirname, '.vision-cache');

const sharedProxyEnv = {
	ADDRESS_HEADER: process.env.ADDRESS_HEADER || 'x-forwarded-for',
	PROTOCOL_HEADER: process.env.PROTOCOL_HEADER || 'x-forwarded-proto',
	HOST_HEADER: process.env.HOST_HEADER || 'host',
	XFF_DEPTH: process.env.XFF_DEPTH || '1',
	VISION_CACHE_DIR: process.env.VISION_CACHE_DIR || defaultCacheDir,
	VISION_MAX_CONCURRENCY: process.env.VISION_MAX_CONCURRENCY || '1'
};

module.exports = {
	apps: [
		{
			name: 'mural-map',
			script: 'build/index.js',
			// Single fork instance avoids duplicating ~250MB+ ONNX model weights across workers
			instances: 1,
			exec_mode: 'fork',
			max_memory_restart: process.env.PM2_MAX_MEMORY || '1500M',
			kill_timeout: 10000,
			env: {
				NODE_ENV: 'production',
				PORT: process.env.PORT || '3000',
				...sharedProxyEnv
			}
		},
		{
			name: 'mural-map-staging',
			script: 'build/index.js',
			instances: 1,
			exec_mode: 'fork',
			max_memory_restart: process.env.PM2_MAX_MEMORY || '1500M',
			kill_timeout: 10000,
			env: {
				NODE_ENV: 'staging',
				PORT: process.env.PORT || '3001',
				...sharedProxyEnv
			}
		}
	]
};
