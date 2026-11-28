import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

// ============================================================================
// HYDERABAD CLASSIFIEDS AGGREGATOR v6 (150+ Rent Focus + Multi-Page Portals + Dedupe)
// ============================================================================

const LOCALITY_ALIASES = [
  { canonical: 'Gachibowli', aliases: ['gachibowli', 'gowlidoddy', 'gawaldoddi'] },
  { canonical: 'Kondapur', aliases: ['kondapur', 'whitefields', 'kothaguda'] },
  { canonical: 'Madhapur', aliases: ['madhapur', 'ayyappa society', 'kavuri hills', 'raidurg', 'rai durg', 'vittal rao nagar'] },
  { canonical: 'Hitec City', aliases: ['hitec city', 'hi-tech city', 'hitech city', 'hi tech city', 'cyberabad'] },
  { canonical: 'Kokapet', aliases: ['kokapet', 'neopolis'] },
  { canonical: 'Manikonda', aliases: ['manikonda', 'puppalaguda', 'al kapoor', 'alkapur', 'lanco hills'] },
  { canonical: 'Narsingi', aliases: ['narsingi'] },
  { canonical: 'Financial District', aliases: ['financial district', 'nanakramguda', 'khajaguda', 'wipro circle'] },
  { canonical: 'Nallagandla', aliases: ['nallagandla', 'tellapur', 'osman nagar', 'velimela', 'kollur'] },
  { canonical: 'Hafeezpet', aliases: ['hafeezpet', 'hafizpet', 'miyapur', 'chandanagar', 'lingampally', 'ameenpur', 'patancheru', 'bhel', 'beeramguda', 'ramachandra puram', 'ramachandrapuram'] },
  { canonical: 'Kukatpally', aliases: ['kukatpally', 'kphb', 'moosapet', 'pragathi nagar', 'nizampet', 'bachupally', 'bowrampet', 'mallampet', 'gajularamaram', 'borabanda', 'kundanpally'] },
  { canonical: 'Kompally', aliases: ['kompally', 'alwal', 'bowenpally', 'trimulgherry', 'sainikpuri', 'ecil', 'as rao nagar', 'as-rao-nagar', 'malkajgiri', 'bollaram', 'medchal', 'jeedimetla', 'kapra', 'rampally'] },
  { canonical: 'Begumpet', aliases: ['begumpet', 'secunderabad', 'ameerpet', 'sr nagar', 'sanjeeva reddy nagar', 'somajiguda', 'panjagutta', 'yousufguda', 'moti nagar', 'erragadda', 'marredpally', 'karkhana', 'prakash nagar', 'p janardhan reddy nagar'] },
  { canonical: 'Banjara Hills', aliases: ['banjara hills', 'jubilee hills', 'masab tank', 'himayatnagar', 'lakdi ka pul', 'nampally', 'abids', 'koti', 'narayanguda', 'chikkadpally', 'golconda', 'bahadurpura', 'goshamahal', 'asif nagar', 'erramanzil', 'hill fort'] },
  { canonical: 'Attapur', aliases: ['attapur', 'mehdipatnam', 'tolichowki', 'shaikpet', 'rajendranagar', 'kismatpur', 'bandlaguda jagir', 'balapur', 'peeramcheru', 'upparpally'] },
  { canonical: 'LB Nagar', aliases: ['lb nagar', 'dilsukhnagar', 'vanasthalipuram', 'vanastalipuram', 'nagole', 'saroornagar', 'karmanghat', 'hayathnagar', 'malakpet', 'chaderghat', 'saidabad', 'santosh nagar', 'kothapet', 'venkatapuram', 'mallapur'] },
  { canonical: 'Uppal', aliases: ['uppal', 'habsiguda', 'tarnaka', 'nacharam', 'boduppal', 'peerzadiguda', 'pocharam', 'ghatkesar', 'cherlapally', 'bn reddy nagar', 'bapu nagar'] },
  { canonical: 'Shamshabad', aliases: ['shamshabad', 'adibatla', 'maheshwaram', 'tukkuguda', 'shadnagar', 'ibrahimpatnam'] }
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

// Multi-page rental & flatmate portals (pages 1..8 where supported)
const PAGINATED_RENTAL_SOURCES = [
  { baseUrl: 'https://rentmeup.in/flats-and-rooms-in-hyderabad', pageParam: 'page', pages: 8, label: 'RentMeUp', defaultMode: 'Rent' },
  { baseUrl: 'https://findmyroom.in/properties/hyderabad', pageParam: 'page', pages: 8, label: 'FindMyRoom', defaultMode: 'Rent' },
  { baseUrl: 'https://findghosla.com/flatmates-in-hyderabad', pageParam: 'page', pages: 6, label: 'Ghosla', defaultMode: 'Rent' },
  { baseUrl: 'https://nextflat.in/flatmates/flatmates-in-hyderabad', pageParam: 'page', pages: 5, label: 'NextFlat', defaultMode: 'Rent' },
  { baseUrl: 'https://www.roomies.co.in/hyderabad-telangana', pageParam: 'page', pages: 4, label: 'Roomies', defaultMode: 'Rent' },
  { baseUrl: 'https://www.nestaway.com/hyderabad', pageParam: null, pages: 1, label: 'Nestaway', defaultMode: 'Rent' }
];

const SALE_PORTAL_PAGES = [
  { url: 'https://www.realestatee.in/all-properties/', label: 'RealEstatee', defaultMode: 'Sale' },
  { url: 'https://www.realestatee.in/all-properties/page/2/', label: 'RealEstatee', defaultMode: 'Sale' },
  { url: 'https://www.openplotsandvillas.com/properties/flats-for-sale-in-hyderabad/', label: 'OpenPlots', defaultMode: 'Sale' },
  { url: 'https://www.openplotsandvillas.com/properties/open-plots-for-sale-in-hyderabad/', label: 'OpenPlots', defaultMode: 'Sale' },
  { url: 'https://www.openplotsandvillas.com/properties/villas-for-sale-in-hyderabad/', label: 'OpenPlots', defaultMode: 'Sale' }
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
    .replace(/&#8377;/g, '₹')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectNeighborhood(text) {
  const lower = text.toLowerCase();
  for (const entry of LOCALITY_ALIASES) {
    for (const alias of entry.aliases) {
      const re = new RegExp(`\\b${escapeRegex(alias)}\\b`, 'i');
      if (re.test(lower)) return entry.canonical;
    }
  }
  return null;
}

function isActualClassified(text) {
  if (!text || text.length < 18) return false;
  const lower = text.toLowerCase();
  if (/\b(bangalore|bengaluru|chennai|pune|mumbai|delhi|noida|gurgaon|kolkata)\b/i.test(lower) && !/\bhyderabad\b/i.test(lower)) {
    return false;
  }
  if (/\b(for posting your flat|disclaimer: don't pay any advance|join this group|click on whatsapp contact button)\b/i.test(lower)) {
    return false;
  }
  const hasPropertySignal = /\b(bhk|1\s*rk|1\s*bk|flat|apartment|villa|plot|pg|hostel|co-?living|flatmate|roommate|rent|rental|lease|resale|sq\.?\s*ft|sft|sq\.?\s*yards|sqyd|furnished|unfurnished|semi-?furnished|parking|house for sale|to-?let|tolet|shop|commercial|room|shared room|single bed)\b/i.test(text);
  const hasActionableDetail = /(?:₹|rs\.?|inr\s*[0-9]|[0-9]+\s*k\b|[0-9]+(?:\.[0-9]+)?\s*(?:lakh|lakhs|lac|lacs|cr|crore)\b|[6-9][0-9]{4}[\s\-]?[0-9]{5}|\b[1-5]\s*bhk\b|\bflatmate\b|\broommate\b|\bfor\s+(?:rent|sale)\b)/i.test(text);
  return hasPropertySignal && hasActionableDetail;
}

function detectMode(text, fallback = 'Rent') {
  const lower = text.toLowerCase();
  if (/\b(for sale|selling|resale|buy|plots? for sale|villa for sale|flat for sale|house for sale|crore|cr|sq\.?\s*yards|sqyd)\b/.test(lower)) {
    return 'Sale';
  }
  if (/\b(for rent|rental|flatmate|roommate|pg|paying guest|tenant|lease|to-?let|tolet|replacement needed|looking for a place|budget|per month|\/month)\b/.test(lower)) {
    return 'Rent';
  }
  return fallback;
}

function detectBhk(text) {
  const match = text.match(/\b([1-5](?:\.5)?)\s*BHK\b/i);
  if (match) return `${match[1]} BHK`;
  if (/\b(studio|1\s*rk|1\s*bk)\b/i.test(text)) return '1 RK';
  if (/\b(flatmate|roommate|replacement needed|single occupancy|master bedroom|sharing room|shared room|single bed)\b/i.test(text)) return 'Flatmate';
  if (/\b(pg|hostel|co-?living|shared)\b/i.test(text)) return 'PG / Shared';
  if (/\b(commercial|office space|shop)\b/i.test(text)) return 'Commercial';
  if (/\b(plot|open land|villa|duplex|independent house|g\+[1-4])\b/i.test(text)) return 'Villa / Plot';
  return 'Property';
}

function detectSqft(text) {
  const match = text.match(/\b([0-9]{2,5}(?:,[0-9]{3})?)\s*(?:sq\.?\s*ft|sft|sqft|sq\.?\s*yards|sqyd)\b/i);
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

  const kMatch = text.match(/(?:₹|rs\.?|inr|rent|price|budget)?\s*[:\-]?\s*([1-9][0-9]{1,2})\s*k\b/i);
  if (kMatch) return `₹${kMatch[1]}K`;

  const numMatch = text.match(/(?:₹|rs\.?|inr|rent|price|budget)?\s*[:\-]?\s*([1-9][0-9]{1,2}),?([0-9]{3})\b/i);
  if (numMatch) {
    const thousands = Math.round(parseInt(numMatch[1] + numMatch[2], 10) / 1000);
    if (thousands >= 2 && thousands <= 500) return `₹${thousands}K`;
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
  return s.length > 140 ? `${s.slice(0, 137).trim()}...` : s;
}

// Canonical deduplication hash so identical listings/reposts merge cleanly
function createHash(item) {
  const normSummary = (item.summary || '')
    .toLowerCase()
    .replace(/\b(no brokerage|zero brokerage|direct owner|telegram|rentmeup|findmyroom|ghosla|nextflat|roomies|nestaway)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 48);
  const identity = item.phones && item.phones.length > 0
    ? `${item.phones[0].replace(/\s+/g, '')}_${normSummary.slice(0, 20)}`
    : normSummary;
  const key = `${item.neighborhood}|${item.mode}|${item.bhk}|${identity}`.toLowerCase();
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 14);
}

async function fetchTelegramChannelDeep(username, maxPages = 45) {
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

async function fetchSinglePageHtml(url, label, defaultMode) {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-IN,en;q=0.9'
      }
    });
    if (!res.ok) return [];
    const html = await res.text();
    const results = [];

    // Split by listing containers, cards, paragraphs, or list items
    const blocks = html.split(/<(?:article|li|div|section|p|tr|h2|h3)[^>]*>/i);
    for (const block of blocks) {
      const clean = decodeHtml(block);
      if (clean.length < 22 || clean.length > 600) continue;

      const neighborhood = detectNeighborhood(clean);
      if (!neighborhood || !isActualClassified(clean)) continue;

      const mode = detectMode(clean, defaultMode);
      const hrefMatch = block.match(/href="(\/[^"]+|https?:\/\/[^"]+)"/i);
      let itemUrl = url;
      if (hrefMatch) {
        try {
          itemUrl = hrefMatch[1].startsWith('http')
            ? hrefMatch[1]
            : new URL(hrefMatch[1], url).toString();
        } catch {
          itemUrl = url;
        }
      }

      results.push({
        hash: '',
        source: label,
        sourceUrl: itemUrl,
        postedAt: new Date().toISOString(),
        dateLabel: formatShortDate(new Date().toISOString()),
        mode,
        neighborhood,
        bhk: detectBhk(clean),
        sqft: detectSqft(clean),
        price: detectPrice(clean, mode),
        summary: cleanSummary(clean),
        phones: detectPhones(clean)
      });
    }
    return results;
  } catch {
    return [];
  }
}

async function fetchPaginatedRentalSource(cfg) {
  const all = [];
  for (let p = 1; p <= cfg.pages; p++) {
    const sep = cfg.baseUrl.includes('?') ? '&' : '?';
    const url = (p === 1 || !cfg.pageParam) ? cfg.baseUrl : `${cfg.baseUrl}${sep}${cfg.pageParam}=${p}`;
    const items = await fetchSinglePageHtml(url, cfg.label, cfg.defaultMode);
    if (items.length === 0 && p > 1) break;
    all.push(...items);
  }
  console.log(`[Portal:${cfg.label}] Extracted ${all.length} items across up to ${cfg.pages} pages.`);
  return all;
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

  existing = existing.filter(item =>
    item.source !== 'Web RSS' &&
    item.neighborhood &&
    item.neighborhood !== 'Hyderabad'
  );

  const fetched = [];

  for (const ch of TELEGRAM_CHANNELS) {
    const items = await fetchTelegramChannelDeep(ch, 45);
    console.log(`[Telegram:${ch}] Fetched ${items.length} listings.`);
    fetched.push(...items);
  }

  for (const src of PAGINATED_RENTAL_SOURCES) {
    const items = await fetchPaginatedRentalSource(src);
    fetched.push(...items);
  }

  for (const salePage of SALE_PORTAL_PAGES) {
    const items = await fetchSinglePageHtml(salePage.url, salePage.label, salePage.defaultMode);
    fetched.push(...items);
  }

  for (const item of fetched) {
    item.hash = createHash(item);
  }

  // Merge & deduplicate (also re-hash existing entries so old duplicate reposts merge into one)
  const map = new Map();
  for (const item of existing) {
    const h = createHash(item);
    const prev = map.get(h);
    if (!prev || new Date(item.postedAt) > new Date(prev.postedAt)) {
      map.set(h, { ...item, hash: h });
    }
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

  const rentCount = fresh.filter(x => x.mode === 'Rent').length;
  const saleCount = fresh.filter(x => x.mode === 'Sale').length;

  const output = {
    city: 'Hyderabad',
    updatedAt: new Date().toISOString(),
    totalCount: fresh.length,
    rentCount,
    saleCount,
    listings: fresh
  };

  await fs.mkdir(path.dirname(dataPath), { recursive: true });
  await fs.writeFile(dataPath, JSON.stringify(output, null, 2), 'utf8');
  console.log(`SUCCESS: Cached ${fresh.length} total listings (${rentCount} Rent, ${saleCount} Sale).`);
}

main();
