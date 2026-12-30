const { resolve } = require('node:path')
const config = require(resolve(__dirname, '../engine/config/electron-builder.config.cjs'))
const profile = require('../distribution.json')

if (
  config.appId !== profile.appId ||
  config.productName !== profile.name ||
  config.forceCodeSigning ||
  config.extraMetadata.name !== profile.packageName ||
  config.extraMetadata.version !== profile.version
) {
  throw new Error('Refusing to package a different product or a release channel.')
}

// Keep the upstream build checks and the native hooks. No file, URL, release or updater registration.
module.exports = {
  ...config,
  // Our independent staging directory lies outside the source checkout, so the
  // default output exclusion does not cover dist/ from earlier package runs.
  files: [...config.files, '!dist{,/**/*}', '!.coderabbit.yaml'],
  electronDist: resolve(__dirname, '../engine/node_modules/electron/dist'),
  protocols: [],
  publish: null,
  mac: {
    ...config.mac,
    minimumSystemVersion: '13.5',
    fileAssociations: [],
    identity: null,
    notarize: false,
    extraResources: [
      ...config.mac.extraResources,
      {
        from: '../../noven/dist',
        to: 'studio/dist',
        filter: ['**/*', '!desktop.mjs', '!main.mjs']
      },
      { from: '../../noven/assets', to: 'studio/assets' },
      { from: '../../noven/licenses', to: 'studio/licenses' },
      { from: 'LICENSE', to: 'licenses/Orca-MIT.txt' },
      { from: '../distribution.json', to: 'licenses/Noven-Distribution.json' }
    ]
  }
}
