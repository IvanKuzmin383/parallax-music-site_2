import type { UploadDraftPayload } from "./upload-drafts"
import { formatMoscowDateString } from "./moscow-time"
import { quoteRelease } from "./release-pricing"
import { getServicePriceRubMap } from "./service-prices"

export { addonBundleItemsFromUploadDraftPayload, payloadForUploadDraftPricing } from "./upload-addon-pricing"

/** Только создание нового черновика. Для сохранённого сначала сверяем его оплату. */
export async function quoteNewUploadDraft(payload: UploadDraftPayload) {
  return quoteRelease(payload, {
    today: formatMoscowDateString(new Date()),
    prices: await getServicePriceRubMap(),
    coverage: null,
  })
}
