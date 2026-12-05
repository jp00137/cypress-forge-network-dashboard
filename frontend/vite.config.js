import {defineConfig} from 'vite';

// The backend's Content-Security-Policy only allows same-origin fonts and scripts, so never inline
// assets (bundled fonts) as data: URIs.
export default defineConfig({build: {assetsInlineLimit: 0}});
