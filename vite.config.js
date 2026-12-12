import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// Relative base works for any GitHub Pages repo path.
export default defineConfig({ base: './', plugins: [react()] });
