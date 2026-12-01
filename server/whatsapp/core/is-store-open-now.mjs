

export function isStoreOpenNow(hoursText = '', nowDate = new Date()) {
  const clean = String(hoursText || '').trim();
  if (!clean) return { open: null, normalizedHours: '', reason: 'unknown_hours' };
  if (/24\s?h|24\s?horas/i.test(clean)) {
    return { open: true, normalizedHours: clean, reason: 'open_24h' };
  }
  const timeRange = clean.match(/(\d{1,2})(?:h|:(\d{2}))?\s*(?:às|a|-|até)\s*(\d{1,2})(?:h|:(\d{2}))?/i);
  if (!timeRange) {
    return { open: true, normalizedHours: clean, reason: 'unstructured_hours' };
  }
  const startMins = Number(timeRange[1]) * 60 + Number(timeRange[2] || 0);
  const endMins = Number(timeRange[3]) * 60 + Number(timeRange[4] || 0);
  const day = nowDate.getDay(); // 0 = Dom, 6 = Sab
  if (day === 0 && !/dom|todos/i.test(clean)) {
    return { open: false, normalizedHours: clean, reason: 'closed_sunday' };
  }
  if (day === 6 && /seg\s*(?:a|à|-)\s*sex/i.test(clean)) {
    return { open: false, normalizedHours: clean, reason: 'closed_saturday' };
  }
  const curMins = nowDate.getHours() * 60 + nowDate.getMinutes();
  const isWithin = endMins >= startMins
    ? curMins >= startMins && curMins <= endMins
    : curMins >= startMins || curMins <= endMins;
  return {
    open: isWithin,
    normalizedHours: clean,
    reason: isWithin ? 'within_hours' : 'outside_hours',
  };
}
