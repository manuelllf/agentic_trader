/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: "widget",
  name: "VennettWidgets",
  displayName: "Vennett",
  deploymentTarget: "17.0",
  frameworks: ["SwiftUI", "WidgetKit", "AppIntents"],
  // Logo oficial de Vennett (el de la web), dentro del widget como «VennettLogo».
  images: {
    VennettLogo: "../assets/vennett-logo.png",
  },
  // Mismo grupo de la app: ahí lee la instantánea que deja la app.
  entitlements: {
    "com.apple.security.application-groups": config.ios.entitlements["com.apple.security.application-groups"],
  },
});
