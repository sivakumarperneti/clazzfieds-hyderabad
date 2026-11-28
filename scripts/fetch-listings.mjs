import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

// ============================================================================
// HIGH-VOLUME HYDERABAD AGGREGATOR (Telegram Deep History + Reddit + Bing/Google RSS + Sitemaps/Public Pages)
// ============================================================================
const HYDERABAD_LOCALITIES = [
  'Gachibowli', 'Kondapur', 'Madhapur', 'Hitec City', 'HITEC City', 'Kokapet',
  'Manikonda', 'Narsingi', 'Financial District', 'Kukatpally', 'KPHB', 'Miyapur',
  'Bachupally', 'Nizampet', 'Chandanagar', 'Lingampally', 'Tellapur', 'Nallagandla',
  'Banjara Hills', 'Jubilee Hills', 'Begumpet', 'Secunderabad', 'Ameerpet',
  'Somajiguda', 'Panjagutta', 'SR Nagar', 'Sanathnagar', 'Balanagar',
  'LB Nagar', 'Uppal', 'Dilsukhnagar', 'Habsiguda', 'Tarnaka', 'Nacharam',
  'ECIL', 'AS Rao Nagar', 'Sainikpuri', 'Kompally', 'Alwal', 'Bowenpally',
  'Attapur', 'Mehdipatnam', 'Tolichowki', 'Shaikpet', 'Raidurg', 'Puppalaguda',
  'Khajaguda', 'Nanakramguda', 'Shamshabad', 'Adibatla', 'Pocharam', 'Boduppal',
  'Hafeezpet', 'Yousufguda', 'Nampally', 'Ameenpur', 'Masab Tank', 'Himayatnagar',
  'Kothaguda', 'Moti Nagar', 'Erragadda', 'Borabanda', 'Moosapet', 'Pragathi Nagar',
  'Bowrampet', 'Mallampet', 'Dundigal', 'Gajularamaram', 'Jeedimetla', 'Malkajgiri',
  'Trimulgherry', 'Marredpally', 'Karkhana', 'Paradise', 'RTC X Roads', 'Chikkadpally',
  'Narayanguda', 'Koti', 'Abids', 'Malakpet', 'Santosh Nagar', 'Saidabad',
  'Saroornagar', 'Nagole', 'Hayathnagar', 'Vanasthalipuram', 'Karmanghat',
  'Champapet', 'Rajendranagar', 'Kismatpur', 'Bandlaguda Jagir', 'Peeramcheruvu',
  'Moinabad', 'Shankarpally', 'Patancheru', 'BHEL', 'Beeramguda', 'Isnapur',
  'Gandi Maisamma', 'Medchal', 'Kollur', 'Osman Nagar', 'Velimela', 'Mokila'
];

const UNIQUE_AREAS = [...new Set(HYDERABAD_LOCALITIES.map(a => a.trim()).filter(Boolean))];

// 1. Verified active Hyderabad Telegram channels (deep crawl up to 20 pages = ~300+ posts per channel)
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

// 2. Reddit Hyderabad Real Estate Subreddits (both .rss and old.reddit HTML fallback)
const REDDIT_FEEDS = [
  'https://www.reddit.com/r/HyderabadRentals/new/.rss?limit=100',
  'https://www.reddit.com/r/HyderabadBuySell/new/.rss?limit=100',
  'https://www.reddit.com/r/rent_buy_sell_hyd/new/.rss?limit=100',
  'https://www.reddit.com/r/hyderabad/search.rss?q=BHK+OR+rent+OR+flatmate+OR+flat+OR+PG&restrict_sr=1&sort=new&limit=100',
  'https://www.reddit.com/r/indianrealestate/search.rss?q=Hyderabad&restrict_sr=1&sort=new&limit=100'
];

// 3. Bing News/Web RSS + Google News RSS across major Hyderabad corridors (no rate-limit blocks)
const CORRIDORS = [
  'Gachibowli', 'Kondapur', 'Madhapur', 'Hitec City', 'Kokapet', 'Manikonda',
  'Narsingi', 'Kukatpally', 'KPHB', 'Miyapur', 'Bachupally', 'Nizampet',
  'Tellapur', 'Nallagandla', 'Banjara Hills', 'Jubilee Hills', 'Begumpet',
  'Secunderabad', 'Ameerpet', 'LB Nagar', 'Uppal', 'Dilsukhnagar', 'Kompally',
  'Attapur', 'Tolichowki', 'Nanakramguda', 'Hafeezpet', 'Pragathi Nagar',
  'Kollur', 'Patancheru', 'Shamshabad', 'Sainikpuri', 'Malkajgiri', 'Nagole'
];

const WEB_RSS_FEEDS = [
  // Bing RSS search feeds (returns rich web snippets from classified portals, forums & blogs)
  ...CORRIDORS.map(area =>
    `https://www.bing.com/news/search?q=${encodeURIComponent(`"${area}" Hyderabad (BHK OR rent OR flat OR sale)`)}&format=rss`
  ),
  ...CORRIDORS.map(area =>
    `https://news.google.com/rss/search?q=${encodeURIComponent(`"${area}" "Hyderabad" (BHK OR rent OR flat OR flatmate OR sale)`)}&hl=en-IN&gl=IN&ceid=IN:en`
  ),
  'https://news.google.com/rss/search?q=%22for+rent%22+%22Hyderabad%22+%22BHK%22&hl=en-IN&gl=IN&ceid=IN:en',
  'https://news.google.com/rss/search?q=%22for+sale%22+%22Hyderabad%22+%22BHK%22&hl=en-IN&gl=IN&ceid=IN:en',
  'https://news.google.com/rss/search?q=%22flatmate%22+%22Hyderabad%22&hl=en-IN&gl=IN&ceid=IN:en'
];

// 4. Open public Hyderabad property listing pages (clean HTML extraction)
const PUBLIC_DIRECTORY_PAGES = [
  { url: 'https://www.openplotsandvillas.com/properties/flats-for-sale-in-hyderabad/', defaultMode: 'Sale', label: 'OpenPlots' },
  { url: 'https://www.openplotsandvillas.com/properties/open-plots-for-sale-in-hyderabad/', defaultMode: 'Sale', label: 'OpenPlots' },
  { url: 'https://www.openplotsandvillas.com/properties/villas-for-sale-in-hyderabad/', defaultMode: 'Sale', label: 'OpenPlots' }
];

const MAX_AGE_DAYS = 90; // Keep 90 days of cached listings so the pool grows steadily past 100+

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

function detectNeighborhood(text) {
  const lower = text.toLowerCase();
  for (const area of UNIQUE_AREAS) {
    if (lower.includes(area.toLowerCase())) {
      if (area.toLowerCase() === 'hitec city') return 'Hitec City';
      if (area.toLowerCase() === 'vanastalipuram') return 'Vanasthalipuram';
      return area;
    }
  }
  if (/\bhyderabad\b/i.test(lower)) return 'Hyderabad';
  return null;
}

function detectMode(text, fallback = 'Rent') {
  const lower = text.toLowerCase();
  if (/\b(for sale|selling|resale|buy|plots? for sale|villa for sale|flat for sale|crore|cr|sq\.?\s*yards)\b/.test(lower)) {
    return 'Sale';
  }
  if (/\b(for rent|rental|flatmate|roommate|pg|paying guest|tenant|lease|to-?let|tolet)\b/.test(lower)) {
    return 'Rent';
  }
  return fallback;
}

function detectBhk(text) {
  const match = text.match(/\b([1-5](?:\.5)?)\s*BHK\b/i);
  if (match) return `${match[1]} BHK`;
  if (/\b(studio|1\s*rk)\b/i.test(text)) return '1 RK';
  if (/\b(flatmate|roommate|single occupancy|master bedroom|sharing room|1 bedroom available)\b/i.test(text)) return 'Flatmate';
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

  // Indian comma format like ₹ 1,57,19,550 or ₹ 68,60,709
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
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > 140 ? `${s.slice(0, 137).trim()}...` : s;
}

function createHash(item) {
  const key = `${item.neighborhood}|${item.mode}|${item.bhk}|${item.phones.join(',') || item.summary.slice(0, 50)}`.toLowerCase();
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 14);
}

// 1. Deep Telegram Channel Crawler (walks backward up to 20 pages per channel)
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

        // Exclude posts explicitly for other cities unless Hyderabad is also mentioned
        if (/\b(bangalore|bengaluru|chennai|pune|mumbai|delhi|noida|gurgaon)\b/i.test(rawText) && !/\bhyderabad\b/i.test(rawText)) {
          continue;
        }

        const neighborhood = detectNeighborhood(rawText);
        if (!neighborhood) continue;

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

// 2. RSS Fetcher (Reddit + Bing RSS + Google RSS)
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
      if (!/\b(bhk|rent|flat|flatmate|room|house|villa|plot|pg|apartment|tenant|brokerage|lease|resale|sq\.?\s*ft)\b/i.test(combined)) continue;

      const neighborhood = detectNeighborhood(combined);
      if (!neighborhood) continue;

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

// 3. Public Open Directory Scraper (extracts structured property cards from open Hyderabad pages)
async function fetchPublicDirectory(dirConfig) {
  try {
    const res = await fetch(dirConfig.url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
    });
    if (!res.ok) return [];
    const html = await res.text();
    const text = decodeHtml(html);

    const results = [];
    // Match patterns like "2 BHK Flat for Sale in LB Nagar, Hyderabad ... Area 915 Sq Ft ... ₹ 68,60,709"
    const chunks = text.split(/(?=\b[1-5]\s*BHK\s+(?:Flat|Apartment|Villa|Independent House)\s+for\s+(?:Sale|Rent)\s+in\s+)/i);
    for (const chunk of chunks) {
      if (chunk.length < 30 || chunk.length > 600) continue;
      const locMatch = chunk.match(/in\s+([A-Za-z\s]+?),\s*Hyderabad/i);
      const neighborhood = locMatch ? (detectNeighborhood(locMatch[1]) || locMatch[1].trim()) : detectNeighborhood(chunk);
      if (!neighborhood) continue;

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

  const fetched = [];

  // 1. Deep Telegram crawl (20 pages per channel)
  for (const ch of TELEGRAM_CHANNELS) {
    const items = await fetchTelegramChannelDeep(ch, 20);
    console.log(`[Telegram:${ch}] Fetched ${items.length} Hyderabad items.`);
    fetched.push(...items);
  }

  // 2. Reddit + Bing RSS + Google News RSS
  const allFeeds = [...REDDIT_FEEDS, ...WEB_RSS_FEEDS];
  const rssItems = await mapWithConcurrency(allFeeds, 10, fetchRssFeed);
  console.log(`[RSS across ${allFeeds.length} feeds] Fetched ${rssItems.length} Hyderabad items.`);
  fetched.push(...rssItems);

  // 3. Public Open Directory Pages
  for (const dir of PUBLIC_DIRECTORY_PAGES) {
    const dirItems = await fetchPublicDirectory(dir);
    console.log(`[Directory:${dir.label}] Fetched ${dirItems.length} Hyderabad items.`);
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
  console.log(`SUCCESS: Cached ${fresh.length} total Hyderabad listings.`);
}

main();
