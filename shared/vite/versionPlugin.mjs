import crypto from 'node:crypto';

/**
 * Emits dist/version.json on every production build and exposes VITE_APP_BUILD_ID
 * so browsers automatically detect fresh deployments with zero stale cache lag.
 */
export function versionManifestPlugin(edition = 'client') {
  const stamp = process.env.GITHUB_SHA
    ? String(process.env.GITHUB_SHA).slice(0, 10)
    : crypto.randomBytes(4).toString('hex');
  const buildId = `${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 12)}-${stamp}`;

  return {
    name: 'scraper-version-manifest',
    config() {
      return {
        define: {
          'import.meta.env.VITE_APP_BUILD_ID': JSON.stringify(buildId)
        }
      };
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({
          buildId,
          edition,
          builtAt: new Date().toISOString()
        }, null, 2)
      });
    }
  };
}
