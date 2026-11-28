import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

// ============================================================================
// TIGHTENED HYDERABAD CLASSIFIEDS AGGREGATOR (Strict Locality + Clean Data)
// ============================================================================

// Canonical Hyderabad localities with aliases mapped to clean display names
const LOCALITY_ALIASES = [
  // West / IT Corridor
  { canonical: 'Gachibowli', aliases: ['gachibowli'] },
  { canonical: 'Kondapur', aliases: ['kondapur', 'whitefields', 'whitefield hyderabad', 'kothaguda'] },
  { canonical: 'Madhapur', aliases: ['madhapur', 'ayyappa society', 'kavuri hills', 'raidurg'] },
  { canonical: 'Hitec City', aliases: ['hitec city', 'hi-tech city', 'hitech city', 'cyberabad'] },
  { canonical: 'Kokapet', aliases: ['kokapet', 'neopolis'] },
  { canonical: 'Manikonda', aliases: ['manikonda', 'puppalaguda', 'al kapoor'] },
  { canonical: 'Narsingi', aliases: ['narsingi'] },
  { canonical: 'Financial District', aliases: ['financial district', 'nanakramguda', 'khajaguda', 'wipro circle'] },
  { canonical: 'Nallagandla', aliases: ['nallagandla', 'tellapur', 'osman nagar', 'velimela', 'kollur'] },
  { canonical: 'Hafeezpet', aliases: ['hafeezpet', 'miyapur', 'chandanagar', 'lingampally'] },

  // North / Northwest
  { canonical: 'Kukatpally', aliases: ['kukatpally', 'kphb', 'moosapet', 'pragathi nagar', 'nizampet', 'bachupally'] },
  { canonical: 'Kompally', aliases: ['kompally', 'alwal', 'bowenpally', 'trimulgherry', 'sainikpuri', 'ecil', 'as rao nagar', 'malkajgiri'] },
  { canonical: 'Begumpet', aliases: ['begumpet', 'secunderabad', 'ameerpet', 'sr nagar', 'somajiguda', 'panjagutta', 'yousufguda', 'moti nagar', 'erragadda'] },

  // Central / Banjara & Jubilee
  { canonical: 'Banjara Hills', aliases: ['banjara hills', 'jubilee hills', 'masab tank', 'himayatnagar', 'lakdi ka pul', 'nampally', 'abids', 'koti'] },

  // South / East
  { canonical: 'Attapur', aliases: ['attapur', 'mehdipatnam', 'tolichowki', 'shaikpet', 'rajendranagar', 'kismatpur', 'bandlaguda jagir'] },
  { canonical: 'LB Nagar', aliases: ['lb nagar', 'dilsukhnagar', 'vanasthalipuram', 'vanastalipuram', 'nagole', 'saroornagar', 'karmanghat', 'hayathnagar'] },
  { canonical: 'Uppal', aliases: ['uppal', 'habsiguda', 'tarnaka', 'nacharam', 'boduppal', 'peerzadiguda', 'pocharam', 'ghatkesar'] },
  { canonical: 'Shamshabad', aliases: ['shamshabad', 'adibatla', 'maheshwaram'] }
];

const TELEGRAM_CHANNELS = [
  'hyderabadrental',
  'hyderabadrealestateservices',
  'flatsandflatmateshyderabad',
  'hyderabadflats',
  'hydflatmates',
  'hyderabad_flats_flatmates',
  'hyd_rentals',
  'hyderabadpg',
  'hyderabadrealestate',
  'hyderabadproperties'
];

const REDDIT_FEEDS = [
  'https://www.reddit.com/r/HyderabadRentals/new/.rss?limit=100',
  'https://www.reddit.com/r/HyderabadFlatRentals/new/.rss?limit=100',
  'https://www.reddit.com/r/HyderabadFlatmates/new/.rss?limit=100',
  'https://www.reddit.com/r/HyderabadBuySell/new/.rss?limit=100',
  'https://www.reddit.com/r/rent_buy_sell_hyd/new/.rss?limit=100',
  'https://www.reddit.com/r/hyderabad/search.rss?q=BHK+OR+rent+OR+flatmate+OR+flat+OR+PG&restrict_sr=1&sort=new&limit=100'
];

const CORRIDORS = [
  'Gachibowli', 'Kondapur', 'Madhapur', 'Hitec City', 'Kokapet', 'Manikonda',
  'Narsingi', 'Kukatpally', 'KPHB', 'Miyapur', 'Bachupally', 'Nizampet',
  'Tellapur', 'Nallagandla', 'Banjara Hills', 'Jubilee Hills', 'Begumpet',
  'Secunderabad', 'Ameerpet', 'LB Nagar', 'Uppal', 'Dilsukhnagar', 'Kompally',
  'Attapur', 'Tolichowki', 'Nanakramguda', 'Hafeezpet', 'Pragathi Nagar',
  'Shamshabad', 'Sainikpuri', 'Malkajgiri', 'Nagole'
];

const WEB_RSS_FEEDS = [
  ...CORRIDORS.map(area =>
    `https://www.bing.com/news/search?q=${encodeURIComponent(`"${area}" Hyderabad (BHK OR rent OR flat OR sale)`)}&format=rss`
  ),
  ...CORRIDORS.map(area =>
    `https://news.google.com/rss/search?q=${encodeURIComponent(`"${area}" "Hyderabad" (BHK OR rent OR flat OR flatmate OR sale)`)}&hl=en-IN&gl=IN&ceid=IN:en`
  )
];

const PUBLIC_DIRECTORY_PAGES = [
  { url: 'https://www.openplotsandvillas.com/properties/flats-for-sale-in-hyderabad/', defaultMode: 'Sale', label: 'OpenPlots' },
  { url: 'https://www.openplotsandvillas.com/properties/open-plots-for-sale-in-hyderabad/', defaultMode: 'Sale', label: 'OpenPlots' },
  { url: 'https://www.openplotsandvillas.com/properties/villas-for-sale-in-hyderabad/', defaultMode: 'Sale', label: 'OpenPlots' }
];

const MAX_AGE_DAYS = 90;

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function decodeHtml(str) {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#x2F;/gi, '/')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Strict word-boundary locality detection (prevents false substring matches)
function detectNeighborhood(text) {
  const lower = text.toLowerCase();
  for (const entry of LOCALITY_ALIASES) {
    for (const alias of entry.aliases) {
      const re = new RegExp(`\\b${escapeRegex(alias)}\\b`, 'i');
      if (re.test(lower)) {
        return entry.canonical;
      }
    }
  }
  // Reject posts that only say "Hyderabad" without a specific locality
  return null;
}

// Filter out news articles, blogs, legal/tax opinions, or non-listing chatter
function isActualClassified(text) {
  const lower = text.toLowerCase();
  if (/\b(benami|income tax|stamp duty|circle rate|rera rules|court|high court|ed raids|stock market|ipo|gdp|weather|forecast|traffic jam)\b/.test(lower)) {
    return false;
  }
  const hasPropertySignal = /\b(bhk|1\s*rk|flat|apartment|villa|plot|pg|hostel|co-?living|flatmate|roommate|rent|rental|lease|resale|sq\.?\s*ft|sq\.?\s*yards|furnished|unfurnished|semi-?furnished|parking)\b/i.test(text);
  const hasContactOrPriceOrSpec = /(?:₹|rs\.?|inr\s*[0-9]|[0-9]+\s*k\b|[0-9]+(?:\.[0-9]+)?\s*(?:lakh|lakhs|cr|crore)\b|[6-9][0-9]{4}[\s\-]?[0-9]{5}|\b[1-5]\s*bhk\b|\bflatmate\b|\broommate\b)/i.test(text);
  return hasPropertySignal && hasContactOrPriceOrSpec;
}

function detectMode(text, fallback = 'Rent') {
  const lower = text.toLowerCase();
  if (/\b(for sale|selling|resale|buy|plots? for sale|villa for sale|flat for sale|crore|cr|sq\.?\s*yards)\b/.test(lower)) {
    return 'Sale';
  }
  if (/\b(for rent|rental|flatmate|roommate|pg|paying guest|tenant|lease|to-?let|tolet|replacement needed)\b/.test(lower)) {
    return 'Rent';
  }
  return fallback;
}

function detectBhk(text) {
  const match = text.match(/\b([1-5](?:\.5)?)\s*BHK\b/i);
  if (match) return `${match[1]} BHK`;
  if (/\b(studio|1\s*rk)\b/i.test(text)) return '1 RK';
  if (/\b(flatmate|roommate|replacement needed|single occupancy|master bedroom|sharing room)\b/i.test(text)) return 'Flatmate';
  if (/\b(pg|hostel|co-?living|shared)\b/i.test(text)) return 'PG / Shared';
  if (/\b(commercial|office space|shop)\b/i.test(text)) return 'Commercial';
  if (/\b(plot|open land|villa|duplex)\b/i.test(text)) return 'Villa / Plot';
  return 'Property';
}

function detectSqft(text) {
  const match = text.match(/\b([0-9]{3,5}(?:,[0-9]{3})?)\s*(?:sq\.?\s*ft|sft|sqft|sq\.?\s*yards)\b/i);
  return match ? `${match[1].replace(/,/g, '')} sq.ft.` : '';
}

function detectPrice(text, mode) {
  const crMatch = text.match(/(?:₹|rs\.?|inr)?\s*([0-9]+(?:\.[0-9]+)?)\s*(?:cr|crore|crores)\b/i);
  if (crMatch) return `₹${crMatch[1]}Cr`;

  const lakhMatch = text.match(/(?:₹|rs\.?|inr)?\s*([0-9]+(?:\.[0-9]+)?)\s*(?:lakh|lakhs|lac|lacs|l)\b/i);
  if (lakhMatch) {
    const val = parseFloat(lakhMatch[1]);
    return val >= 100 ? `₹${(val / 100).toFixed(2)}Cr` : `₹${lakhMatch[1]}L`;
  }

  const indianFull = text.match(/₹\s*([0-9]{1,2}),([0-9]{2}),([0-9]{3})/);
  if (indianFull) {
    const totalLakhs = parseInt(indianFull[1] + indianFull[2], 10);
    if (totalLakhs >= 100) return `₹${(totalLakhs / 100).toFixed(2)}Cr`;
    return `₹${totalLakhs}L`;
  }

  const kMatch = text.match(/(?:₹|rs\.?|inr|rent)?\s*[:\-]?\s*([1-9][0-9]{1,2})\s*k\b/i);
  if (kMatch) return `₹${kMatch[1]}K`;

  const numMatch = text.match(/(?:₹|rs\.?|inr|rent)\s*[:\-]?\s*([1-9][0-9]{1,2}),?([0-9]{3})\b/i);
  if (numMatch) {
    const thousands = Math.round(parseInt(numMatch[1] + numMatch[2], 10) / 1000);
    if (thousands >= 4 && thousands <= 500) return `₹${thousands}K`;
  }

  return mode === 'Sale' ? 'Price on Call' : 'Ask Rent';
}

function detectPhones(text) {
  const matches = text.match(/(?:\+91[\s\-]?)?[6-9][0-9]{4}[\s\-]?[0-9]{5}/g) || [];
  const cleaned = [...new Set(matches.map(m => {
    const digits = m.replace(/\D/g, '').slice(-10);
    return `${digits.slice(0, 5)} ${digits.slice(5)}`;
  }))];
  return cleaned.slice(0, 2);
}

function formatShortDate(isoDate) {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return 'Recent';
  const day = d.getUTCDate();
  const month = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  return `${day} ${month}`;
}

function cleanSummary(text) {
  let s = text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/#[a-zA-Z0-9_]+/g, '')
    .replace(/CLICK on the LINK BELOW!!|MESSAGE ON WHATSAPP BY CLICKING ANYWHERE ON the WHATSAPP LINK BELOW!!|MESSAGE ON WHATSAPP FOR COMPLETE DETAILS BY CLICKING ANYWHERE ON the WHATSAPP LINK BELOW!!/gi, '')
    .replace(/\b(NO BROKERAGE|ZERO BROKERAGE|DIRECT OWNER)\b/gi, '')
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > 135 ? `${s.slice(0, 132).trim()}...` : s;
}

function createHash(item) {
  const key = `${item.neighborhood}|${item.mode}|${item.bhk}|${item.phones.join(',') || item.summary.slice(0, 50)}`.toLowerCase();
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 14);
}

async function fetchTelegramChannelDeep(username, maxPages = 20) {
  const results = [];
  let beforeId = null;

  for (let page = 0; page < maxPages; page++) {
    const url = beforeId ? `https://t.me/s/${username}?before=${beforeId}` : `https://t.me/s/${username}`;
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
      });
      if (!res.ok) break;
      const html = await res.text();

      const blocks = html.split('tgme_widget_message_wrap');
      if (blocks.length <= 1) break;

      let lowestId = Infinity;
      for (let i = 1; i < blocks.length; i++) {
        const block = blocks[i];
        const textMatch = block.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
        const timeMatch = block.match(/datetime="([^"]+)"/);
        const linkMatch = block.match(/data-post="([^"]+)"/);

        if (linkMatch) {
          const msgNum = parseInt(linkMatch[1].split('/')[1], 10);
          if (!Number.isNaN(msgNum) && msgNum < lowestId) lowestId = msgNum;
        }

        if (!textMatch) continue;
        const rawText = decodeHtml(textMatch[1]);
        if (rawText.length < 25) continue;

        if (/\b(bangalore|bengaluru|chennai|pune|mumbai|delhi|noida|gurgaon)\b/i.test(rawText) && !/\bhyderabad\b/i.test(rawText)) {
          continue;
        }

        const neighborhood = detectNeighborhood(rawText);
        if (!neighborhood || !isActualClassified(rawText)) continue;

        const mode = detectMode(rawText, 'Rent');
        const phones = detectPhones(rawText);

        results.push({
          hash: '',
          source: 'Telegram',
          sourceUrl: linkMatch ? `https://t.me/${linkMatch[1]}` : url,
          postedAt: timeMatch ? timeMatch[1] : new Date().toISOString(),
          dateLabel: formatShortDate(timeMatch ? timeMatch[1] : new Date().toISOString()),
          mode,
          neighborhood,
          bhk: detectBhk(rawText),
          sqft: detectSqft(rawText),
          price: detectPrice(rawText, mode),
          summary: cleanSummary(rawText),
          phones
        });
      }

      if (lowestId === Infinity || lowestId <= 1) break;
      beforeId = lowestId;
    } catch {
      break;
    }
  }
  return results;
}

async function fetchRssFeed(feedUrl) {
  if (!feedUrl) return [];
  try {
    const res = await fetch(feedUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'application/rss+xml, application/xml, text/xml, */*'
      }
    });
    if (!res.ok) return [];
    const xml = await res.text();

    const results = [];
    const entries = xml.split(/<entry>|<item>/i);
    for (let i = 1; i < entries.length; i++) {
      const entry = entries[i];
      const titleMatch = entry.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const contentMatch = entry.match(/<(?:content|description)[^>]*>([\s\S]*?)<\/(?:content|description)>/i);
      const linkMatch = entry.match(/<link[^>]*href="([^"]+)"/i) || entry.match(/<link>([\s\S]*?)<\/link>/i);
      const dateMatch = entry.match(/<(?:published|updated|pubDate)>([\s\S]*?)<\/(?:published|updated|pubDate)>/i);

      const combined = decodeHtml(`${titleMatch ? titleMatch[1] : ''} ${contentMatch ? contentMatch[1] : ''}`);
      const neighborhood = detectNeighborhood(combined);
      if (!neighborhood || !isActualClassified(combined)) continue;

      const mode = detectMode(combined, 'Rent');
      const postedAt = dateMatch ? new Date(dateMatch[1].trim()).toISOString() : new Date().toISOString();
      const sourceLabel = feedUrl.includes('reddit.com') ? 'Reddit' : 'Web RSS';

      results.push({
        hash: '',
        source: sourceLabel,
        sourceUrl: linkMatch ? decodeHtml(linkMatch[1]) : '',
        postedAt,
        dateLabel: formatShortDate(postedAt),
        mode,
        neighborhood,
        bhk: detectBhk(combined),
        sqft: detectSqft(combined),
        price: detectPrice(combined, mode),
        summary: cleanSummary(combined),
        phones: detectPhones(combined)
      });
    }
    return results;
  } catch {
    return [];
  }
}

async function fetchPublicDirectory(dirConfig) {
  try {
    const res = await fetch(dirConfig.url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
    });
    if (!res.ok) return [];
    const html = await res.text();
    const text = decodeHtml(html);

    const results = [];
    const chunks = text.split(/(?=\b[1-5]\s*BHK\s+(?:Flat|Apartment|Villa|Independent House)\s+for\s+(?:Sale|Rent)\s+in\s+)/i);
    for (const chunk of chunks) {
      if (chunk.length < 30 || chunk.length > 600) continue;
      const locMatch = chunk.match(/in\s+([A-Za-z\s]+?),\s*Hyderabad/i);
      const neighborhood = locMatch ? (detectNeighborhood(locMatch[1]) || null) : detectNeighborhood(chunk);
      if (!neighborhood || !isActualClassified(chunk)) continue;

      const mode = detectMode(chunk, dirConfig.defaultMode);
      const bhk = detectBhk(chunk);
      const sqft = detectSqft(chunk);
      const price = detectPrice(chunk, mode);

      results.push({
        hash: '',
        source: dirConfig.label,
        sourceUrl: dirConfig.url,
        postedAt: new Date().toISOString(),
        dateLabel: formatShortDate(new Date().toISOString()),
        mode,
        neighborhood,
        bhk,
        sqft,
        price,
        summary: cleanSummary(chunk),
        phones: detectPhones(chunk)
      });
    }
    return results;
  } catch {
    return [];
  }
}

async function mapWithConcurrency(items, limit, fn) {
  const out = [];
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const cur = idx++;
      const res = await fn(items[cur]);
      out.push(...res);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, worker);
  await Promise.all(workers);
  return out;
}

async function main() {
  const dataPath = path.join(process.cwd(), 'data', 'hyderabad-listings.json');
  let existing = [];
  try {
    const raw = await fs.readFile(dataPath, 'utf8');
    const parsed = JSON.parse(raw);
    existing = Array.isArray(parsed.listings) ? parsed.listings : [];
  } catch {
    existing = [];
  }

  // Clean up any legacy generic "Hyderabad" items from older runs
  existing = existing.filter(item => item.neighborhood && item.neighborhood !== 'Hyderabad');

  const fetched = [];

  for (const ch of TELEGRAM_CHANNELS) {
    const items = await fetchTelegramChannelDeep(ch, 20);
    fetched.push(...items);
  }

  const allFeeds = [...REDDIT_FEEDS, ...WEB_RSS_FEEDS];
  const rssItems = await mapWithConcurrency(allFeeds, 10, fetchRssFeed);
  fetched.push(...rssItems);

  for (const dir of PUBLIC_DIRECTORY_PAGES) {
    const dirItems = await fetchPublicDirectory(dir);
    fetched.push(...dirItems);
  }

  for (const item of fetched) {
    item.hash = createHash(item);
  }

  const map = new Map();
  for (const item of existing) {
    if (item.hash) map.set(item.hash, item);
  }
  for (const item of fetched) {
    const prev = map.get(item.hash);
    map.set(item.hash, prev ? { ...prev, ...item, id: prev.id } : item);
  }

  const cutoff = Date.now() - MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  const fresh = Array.from(map.values())
    .filter(item => {
      const ts = new Date(item.postedAt).getTime();
      return Number.isNaN(ts) || ts >= cutoff;
    })
    .sort((a, b) => new Date(b.postedAt) - new Date(a.postedAt));

  let nextId = fresh.reduce((max, item) => Math.max(max, item.id || 1000), 1000) + 1;
  for (let i = fresh.length - 1; i >= 0; i--) {
    if (!fresh[i].id) {
      fresh[i].id = nextId++;
    }
  }

  const output = {
    city: 'Hyderabad',
    updatedAt: new Date().toISOString(),
    totalCount: fresh.length,
    listings: fresh
  };

  await fs.mkdir(path.dirname(dataPath), { recursive: true });
  await fs.writeFile(dataPath, JSON.stringify(output, null, 2), 'utf8');
  console.log(`SUCCESS: Cached ${fresh.length} clean, locality-verified Hyderabad listings.`);
}

main();
