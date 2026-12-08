// Inline edits: which account fields a CSM can change here, and the Salesforce field each one
// writes back to. In this static demo edits are saved in the browser; the mapping is what a
// production build would sync. Edits apply everywhere (state.tsx), so a forecast change moves
// the renewal forecast, ARR at risk and the work queue too.
import type { Account, Forecast } from './generate.ts'

export interface Edits {
  forecast?: Forecast
  champion?: string
  sponsor?: string
  nextStep?: string
}
export type EditKey = keyof Edits
export const EDITS_KEY = 'edits'
export type EditStore = Record<string, Edits & { at?: Partial<Record<EditKey, number>> }>

export const SF_FIELD: Record<EditKey, string> = {
  forecast: 'Opportunity.ForecastCategoryName (renewal)',
  champion: 'Account.Champion__c',
  sponsor: 'Account.Executive_Sponsor__c',
  nextStep: 'Opportunity.NextStep (renewal)',
}

/** Read-only fields and where they come from, so it is clear why they cannot be edited here. */
export const READ_ONLY_SOURCE = {
  arr: 'billing',
  seats: 'product usage',
  renewal: 'the contract (CPQ)',
  health: 'this dashboard',
} as const

export function applyEdits(a: Account, e: Edits | undefined): Account {
  if (!e) return a
  return {
    ...a,
    forecast: a.forecast && e.forecast ? e.forecast : a.forecast,
    champion: e.champion ?? a.champion,
    sponsor: e.sponsor ?? a.sponsor,
  }
}
