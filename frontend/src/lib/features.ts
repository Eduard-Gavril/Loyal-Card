// Business self-signup (/register). Keep it off until the business terms have been reviewed:
// set VITE_SIGNUP_OPEN=true in the Netlify environment to open it.
export const SIGNUP_OPEN = import.meta.env.VITE_SIGNUP_OPEN === 'true'

// Prices, plan names, upgrade buttons and the paid legal texts. Hidden while the service is free for everybody:
// set VITE_PRICING_VISIBLE=true in the Netlify environment to swap to the paid site and terms.
export const PRICING_VISIBLE = import.meta.env.VITE_PRICING_VISIBLE === 'true'

// Bump this when the business terms / data processing agreement change; it is stored with every signup.
export const BUSINESS_TERMS_VERSION = PRICING_VISIBLE ? 'v1-2026-11' : 'v1-free-2026-12'

