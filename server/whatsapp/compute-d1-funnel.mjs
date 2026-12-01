export function computeD1FunnelMetrics({ storeMetrics = {}, eventsState = {}, orders = [] }) {
  const safeOrders = Array.isArray(orders) ? orders : [];
  const visits = Math.max(0, Number(storeMetrics?.visits_total) || 0, Number(eventsState?.traffic?.visits) || 0);
  const productClicks = Math.max(0, Number(eventsState?.traffic?.productClicks) || 0);
  const d1Orders = safeOrders.filter((order) => order && order.status !== 'cancelado' &&
    (order.whatsapp_purchase_confirmed === true || order.source_channel === 'whatsapp_purchase_message' || order.manual === true));
  const d1ConfirmedOrders = d1Orders.length;
  const d1RevenueCents = d1Orders.reduce((sum, order) => sum + Math.max(0, Number(order.total_cents) || 0), 0);
  const whatsappPurchaseOrdersCount = safeOrders.filter((order) => order &&
    (order.source_channel === 'whatsapp_purchase_message' || order.whatsapp_purchase_confirmed === true)).length;
  const whatsappPurchaseMessages = Math.max(Number(eventsState?.traffic?.whatsappPurchaseMessages) || 0, whatsappPurchaseOrdersCount);
  const denominator = visits > 0 ? visits : productClicks;
  const conversionRatePct = denominator > 0 ? Number(Math.min(100, (d1ConfirmedOrders / denominator) * 100).toFixed(1)) : 0;
  return { visits, productClicks, whatsappPurchaseMessages, d1ConfirmedOrders, d1RevenueCents, conversionRatePct };
}
