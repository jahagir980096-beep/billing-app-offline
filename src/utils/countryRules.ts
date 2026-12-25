/**
 * Single Source of Truth for Automatic Country Rules based on Active Currency (QAR / NPR / INR).
 * Re-exported via `phoneCountryCode.ts` so all Settings, Phone Inputs, Branch forms, and Print Headers stay in sync.
 */
export {
  COUNTRY_RULES_BY_CURRENCY,
  getCountryRulesForCurrency,
  type CountryBusinessRules,
  type SupportedCurrencyCode,
} from './phoneCountryCode';
