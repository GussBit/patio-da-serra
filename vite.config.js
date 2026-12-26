// The HTML reports under qa/ and vendor source maps may be cloud-only.
// Scan just the viewer on startup and keep source maps for our own modules.
export default {
  optimizeDeps:{entries:['index.html'],esbuildOptions:{sourcemap:false}}
}
