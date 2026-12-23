/** The phone's region as a two-letter country code ("IN", "US"), or "" when it has none. */
export function deviceRegion(): string {
  try {
    if (global.isAndroid) return String(java.util.Locale.getDefault().getCountry() || "").toUpperCase();
    if (global.isIOS) return String(NSLocale.currentLocale.objectForKey(NSLocaleCountryCode) || "").toUpperCase();
  } catch {
    // No region: callers fall back to a setting's own default.
  }
  return "";
}
