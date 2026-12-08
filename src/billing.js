// Cobro con Google Play Billing desde la app de Android (Trusted Web Activity) mediante la Digital Goods API.
// En el navegador normal esta API no existe y getPlayBilling() devuelve null.
// Documentación: https://developer.chrome.com/docs/android/trusted-web-activity/receive-payments-play-billing
const PLAY = 'https://play.google.com/billing';

let cached;

export async function getPlayBilling() {
  if (cached !== undefined) return cached;
  cached = null;
  if (!('getDigitalGoodsService' in window) || !('PaymentRequest' in window)) return cached;
  try {
    const service = await window.getDigitalGoodsService(PLAY);
    if (service) cached = wrap(service);
  } catch { /* fuera de la app de Play */ }
  return cached;
}

function wrap(service) {
  return {
    getDetails: ids => service.getDetails(ids),
    listPurchases: () => service.listPurchases(),
    async buy(sku, acknowledgeUrl) {
      const request = new PaymentRequest(
        [{ supportedMethods: PLAY, data: { sku } }],
        // Play Billing ignora este total, pero la API lo exige.
        { total: { label: 'Total', amount: { currency: 'EUR', value: '0' } } },
      );
      const response = await request.show();
      const { purchaseToken } = response.details;
      // Google exige confirmar (acknowledge) la compra desde un servidor en menos de 3 días; si no, la reembolsa.
      if (acknowledgeUrl) {
        const ok = await fetch(acknowledgeUrl, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ purchaseToken, sku }),
        }).then(r => r.ok).catch(() => false);
        await response.complete(ok ? 'success' : 'fail');
        if (!ok) throw new Error('No se ha podido confirmar la compra. Si se llegó a cobrar, Google lo devolverá en unos días.');
      } else {
        await response.complete('success');
      }
      return purchaseToken;
    },
  };
}
