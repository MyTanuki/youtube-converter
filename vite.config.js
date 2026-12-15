export default ({ mode }) => ({
  base: './',
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg'] },
  worker: { format: 'es' },
  build: { target: 'es2022' },
  // `vite build --mode app` (Android/Capacitor bundle). The web build is unchanged:
  // __APP__ is false there, so existing code is unaffected.
  define: { __APP__: JSON.stringify(mode === 'app') },
});
