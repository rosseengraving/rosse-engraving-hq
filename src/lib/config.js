// Business config — everything client-specific in one place, so this
// app can be templated for another small business by swapping this
// file (plus prices.js and branding assets), not by editing components.
// See docs/template-transfer.md.

export const BUSINESS = {
  name: 'Rosse Engraving',
  appName: 'Rosse Engraving HQ',
  ownerName: 'Landon',
  currency: 'CAD'
}

// Sales commission terms.
export const COMMISSION = {
  firstOrderRate: 0.15,
  repeatRate: 0.10
}

// Shown in Settings so anyone can say which version they are on.
export const APP_VERSION = '1.4.1'
