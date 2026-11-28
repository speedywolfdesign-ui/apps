/* ============================================================
   data.js — Synthetic demo telemetry (NOT real Meta/Facebook data)
   Country Facebook-user counts are illustrative approximations
   for visualization purposes only.
   ============================================================ */

// Global reference point (Meta publicly reports ~3B MAU; demo values below are illustrative)
const GLOBAL_TOTAL = 3_100_000_000;

// region keys
const REGIONS = ["Americas", "EMEA", "APAC", "LATAM"];

// lat/lon = approximate country center; users = illustrative monthly active users
const COUNTRIES = [
  { name: "India",        code: "IN", region: "APAC",    lat: 20.59,  lon: 78.96,   users: 390_000_000 },
  { name: "United States",code: "US", region: "Americas",lat: 39.83,  lon: -98.58,  users: 210_000_000 },
  { name: "Indonesia",    code: "ID", region: "APAC",    lat: -2.50,  lon: 118.01,  users: 175_000_000 },
  { name: "Brazil",       code: "BR", region: "LATAM",   lat: -10.33, lon: -53.20,  users: 160_000_000 },
  { name: "Mexico",       code: "MX", region: "LATAM",   lat: 23.63,  lon: -102.55, users: 95_000_000 },
  { name: "Philippines",  code: "PH", region: "APAC",    lat: 12.88,  lon: 121.77,  users: 85_000_000 },
  { name: "Vietnam",      code: "VN", region: "APAC",    lat: 14.06,  lon: 108.28,  users: 78_000_000 },
  { name: "Thailand",     code: "TH", region: "APAC",    lat: 15.87,  lon: 100.99,  users: 60_000_000 },
  { name: "Turkey",       code: "TR", region: "EMEA",    lat: 38.96,  lon: 35.24,   users: 58_000_000 },
  { name: "Egypt",        code: "EG", region: "EMEA",    lat: 26.82,  lon: 30.80,   users: 55_000_000 },
  { name: "Germany",      code: "DE", region: "EMEA",    lat: 51.17,  lon: 10.45,   users: 50_000_000 },
  { name: "United Kingdom",code:"GB", region: "EMEA",    lat: 55.38,  lon: -3.44,   users: 48_000_000 },
  { name: "France",       code: "FR", region: "EMEA",    lat: 46.23,  lon: 2.21,    users: 45_000_000 },
  { name: "Italy",        code: "IT", region: "EMEA",    lat: 41.87,  lon: 12.57,   users: 40_000_000 },
  { name: "Japan",        code: "JP", region: "APAC",    lat: 36.20,  lon: 138.25,  users: 38_000_000 },
  { name: "South Korea",  code: "KR", region: "APAC",    lat: 35.91,  lon: 127.77,  users: 36_000_000 },
  { name: "Spain",        code: "ES", region: "EMEA",    lat: 40.46,  lon: -3.75,   users: 34_000_000 },
  { name: "Canada",       code: "CA", region: "Americas",lat: 56.13,  lon: -106.35, users: 33_000_000 },
  { name: "Australia",    code: "AU", region: "APAC",    lat: -25.27, lon: 133.78,  users: 32_000_000 },
  { name: "Saudi Arabia", code: "SA", region: "EMEA",    lat: 23.89,  lon: 45.08,   users: 30_000_000 },
  { name: "Pakistan",     code: "PK", region: "APAC",    lat: 30.38,  lon: 69.35,   users: 30_000_000 },
  { name: "Bangladesh",   code: "BD", region: "APAC",    lat: 23.68,  lon: 90.36,   users: 28_000_000 },
  { name: "Malaysia",     code: "MY", region: "APAC",    lat: 4.21,   lon: 101.98,  users: 27_000_000 },
  { name: "Argentina",    code: "AR", region: "LATAM",   lat: -38.42, lon: -63.62,  users: 26_000_000 },
  { name: "Colombia",     code: "CO", region: "LATAM",   lat: 4.57,   lon: -74.30,  users: 25_000_000 },
  { name: "Poland",       code: "PL", region: "EMEA",    lat: 51.92,  lon: 19.15,   users: 24_000_000 },
  { name: "Ukraine",      code: "UA", region: "EMEA",    lat: 48.38,  lon: 31.17,   users: 22_000_000 },
  { name: "Nigeria",      code: "NG", region: "EMEA",    lat: 9.08,   lon: 8.68,    users: 22_000_000 },
  { name: "Russia",       code: "RU", region: "EMEA",    lat: 61.52,  lon: 105.32,  users: 21_000_000 },
  { name: "Netherlands",  code: "NL", region: "EMEA",    lat: 52.13,  lon: 5.29,    users: 20_000_000 },
  { name: "Peru",         code: "PE", region: "LATAM",   lat: -9.19,  lon: -75.02,  users: 20_000_000 },
  { name: "Chile",        code: "CL", region: "LATAM",   lat: -35.68, lon: -71.54,  users: 18_000_000 },
  { name: "South Africa", code: "ZA", region: "EMEA",    lat: -30.56, lon: 22.94,   users: 18_000_000 },
  { name: "Romania",      code: "RO", region: "EMEA",    lat: 45.94,  lon: 24.97,   users: 17_000_000 },
  { name: "Sweden",       code: "SE", region: "EMEA",    lat: 60.13,  lon: 18.64,   users: 15_000_000 },
  { name: "Portugal",     code: "PT", region: "EMEA",    lat: 39.40,  lon: -8.22,   users: 14_000_000 },
  { name: "Israel",       code: "IL", region: "EMEA",    lat: 31.05,  lon: 34.85,   users: 14_000_000 },
  { name: "New Zealand",  code: "NZ", region: "APAC",    lat: -40.90, lon: 174.89,  users: 13_000_000 },
  { name: "Greece",       code: "GR", region: "EMEA",    lat: 39.07,  lon: 21.82,   users: 12_000_000 },
  { name: "Hungary",      code: "HU", region: "EMEA",    lat: 47.16,  lon: 19.50,   users: 12_000_000 },
  { name: "Kenya",        code: "KE", region: "EMEA",    lat: -0.02,  lon: 37.91,   users: 11_000_000 },
  { name: "Singapore",    code: "SG", region: "APAC",    lat: 1.35,   lon: 103.82,  users: 11_000_000 }
];

// Synthetic live-activity event types for the sci-fi feed
const EVENT_TYPES = [
  { tag: "SIGNUP",  color: "green",   label: "new account" },
  { tag: "POST",    color: "cyan",    label: "new post" },
  { tag: "LIKE",    color: "magenta", label: "reaction" },
  { tag: "CHECKIN", color: "amber",   label: "check-in" },
  { tag: "STREAM",  color: "cyan",    label: "live stream" },
  { tag: "FRIEND",  color: "green",   label: "connection" }
];

// Hub connections (great-circle arcs between busy countries)
const ARCS = [
  ["US", "IN"], ["US", "BR"], ["US", "GB"], ["US", "MX"], ["US", "JP"],
  ["IN", "ID"], ["IN", "PH"], ["IN", "TR"], ["IN", "AE"], ["IN", "BD"],
  ["BR", "AR"], ["BR", "PT"], ["BR", "ES"], ["MX", "ES"], ["MX", "CO"],
  ["GB", "DE"], ["GB", "NG"], ["GB", "ZA"], ["DE", "FR"], ["DE", "TR"],
  ["ID", "AU"], ["PH", "AU"], ["VN", "JP"], ["KR", "JP"], ["SG", "AU"],
  ["AE", "EG"], ["SA", "TR"], ["NG", "EG"], ["ZA", "IN"], ["RU", "DE"]
];

// Map a few country codes referenced in ARCS that may not be in COUNTRIES
const EXTRA_POINTS = {
  AE: { name: "UAE", lat: 23.42, lon: 53.85 }
};

if (typeof window !== "undefined") {
  window.AetherData = { GLOBAL_TOTAL, REGIONS, COUNTRIES, EVENT_TYPES, ARCS, EXTRA_POINTS };
}
