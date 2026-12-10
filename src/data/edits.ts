// Inline edits: which account fields a CSM can change here, and the Salesforce field each one
// writes back to. In this static demo edits are saved in the browser; the mapping is what a
// production build would sync. Edits apply everywhere (state.tsx), so a forecast change moves
// champion and sponsor everywhere. The forecast field edits the CSM's call (forecastCall.ts), which
// rolls up in the forecast call on Renewals; the system forecast stays calculated.
import type { Account, Forecast } from './generate.ts'

export interface Edits {
  forecast?: Forecast // the CSM's call; stored with the forecast ('csm-forecast'), not here
  forecastReason?: string
  champion?: string
  sponsor?: string
  nextStep?: string
}
export type EditKey = keyof Edits
export const EDITS_KEY = 'edits'
export type EditStore = Record<string, Edits & { at?: Partial<Record<EditKey, number>> }>

export const SF_FIELD: Record<EditKey, string> = {
  forecast: 'Opportunity.ForecastCategoryName (renewal, CSM call)',
  forecastReason: 'Opportunity.Forecast_Reason__c (renewal)',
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
    champion: e.champion ?? a.champion,
    sponsor: e.sponsor ?? a.sponsor,
  }
}
