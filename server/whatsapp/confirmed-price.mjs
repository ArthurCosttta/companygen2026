export function confirmedPrice(item) {
  return item?.priceConfirmed !== false && item?.priceStatus !== 'unknown' && Number.isInteger(item?.priceCents) && item.priceCents > 0;
}
