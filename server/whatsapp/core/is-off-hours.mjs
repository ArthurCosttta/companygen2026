

import { isStoreOpenNow } from './is-store-open-now.mjs';

export function isOffHours(workingHoursNotice = '', nowDate = new Date()) {
  return isStoreOpenNow(workingHoursNotice, nowDate).open === false;
}
